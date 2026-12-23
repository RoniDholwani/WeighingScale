import type {
  RawPacket,
  ScaleDataEvent,
  SerialFraming,
  WeightScaleFeature,
} from "@/types/scale";
import { decodeText } from "./bytes";
import { DEFAULT_FRAMING, endsWithDelimiter, isTerminator } from "./framing";
import { parseWeight, toGrams } from "./weightParser";
import {
  WEIGHT_MEASUREMENT,
  WEIGHT_SCALE_FEATURE,
  decodeWeightMeasurement,
  decodeWeightScaleFeature,
  displayDecimals,
} from "./weightScaleService";

/** How long a delimiter mode waits before showing a message that never ended. */
export const STALL_FLUSH_MS = 1000;
/** Upper bound for one message, so unterminated streams still appear. */
export const MAX_MESSAGE_BYTES = 512;
/** Largest BLE payload at the default MTU; a full one may be a partial message. */
const BLE_DEFAULT_PAYLOAD = 20;

interface Channel {
  buffer: number[];
  /** The next complete message may have lost its beginning. */
  partial: boolean;
  usesTerminators: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  last: RawPacket;
}

type EventDetails = Partial<Pick<ScaleDataEvent, "reading" | "measurement">>;

/**
 * Turns transport packets into console events. Serial bytes are reassembled
 * into messages. BLE packets are listed one by one and, when a message spans
 * several, parsed once it is complete. No bytes are dropped.
 */
export class ScaleDataProcessor {
  private readonly channels = new Map<string, Channel>();
  private framing: SerialFraming = DEFAULT_FRAMING;
  private feature: WeightScaleFeature | null = null;
  private sequence = 0;

  constructor(private readonly onEvent: (event: ScaleDataEvent) => void) {}

  setSerialFraming(framing: SerialFraming): void {
    const modeChanged = framing.mode !== this.framing.mode;
    // Buffered bytes belong to the old mode.
    if (modeChanged) this.markGap("serial");
    this.framing = framing;
  }

  push(packet: RawPacket): void {
    if (packet.method === "ble" && packet.parseable && this.pushWeightScale(packet)) return;

    if (packet.kind === "read") {
      // A read returns the whole current value of the characteristic.
      this.emitParsed(packet, packet.bytes, packet.bytes);
    } else if (packet.bytes.length === 0) {
      this.emit(packet, packet.bytes, "unparsed", "Empty payload");
    } else if (packet.kind === "stream") {
      this.pushStream(packet);
    } else {
      this.pushNotification(packet);
    }
  }

  /** Call when a link closes: shows buffered bytes and forgets its state. */
  close(method: RawPacket["method"]): void {
    for (const [key, channel] of this.channels) {
      if (channel.last.method !== method) continue;
      this.stopTimer(channel);
      // Buffered BLE bytes have already been listed packet by packet.
      if (channel.last.kind === "stream") this.flushIncomplete(channel);
      this.channels.delete(key);
    }
    if (method === "ble") this.feature = null;
  }

  /** Call after lost data, e.g. a serial buffer overrun. */
  markGap(method: RawPacket["method"]): void {
    for (const channel of this.channels.values()) {
      if (channel.last.method !== method) continue;
      if (channel.last.kind === "stream") this.flushIncomplete(channel);
      channel.buffer = [];
      channel.partial = true;
    }
  }

  dispose(): void {
    this.channels.forEach((channel) => this.stopTimer(channel));
    this.channels.clear();
    this.feature = null;
  }

  /** Handles the standard binary characteristics; false for any other. */
  private pushWeightScale(packet: RawPacket): boolean {
    const { bytes, channel } = packet;

    if (channel === WEIGHT_SCALE_FEATURE) {
      const result = decodeWeightScaleFeature(bytes);
      if (!result.ok) {
        this.emit(packet, bytes, "error", result.error);
        return true;
      }
      this.feature = result.value;
      const resolution = result.value.weightResolution;
      this.emit(
        packet,
        bytes,
        "parsed",
        resolution
          ? `Weight Scale Feature: resolution ${resolution.kg} kg / ${resolution.lb} lb`
          : "Weight Scale Feature: resolution not specified",
      );
      return true;
    }

    if (channel !== WEIGHT_MEASUREMENT) return false;

    const result = decodeWeightMeasurement(bytes);
    if (!result.ok) {
      this.emit(packet, bytes, "error", result.error);
      return true;
    }
    const measurement = result.value;
    if (measurement.weight === null) {
      this.emit(packet, bytes, "error", "Scale reported: measurement unsuccessful", {
        measurement,
      });
      return true;
    }
    this.emit(packet, bytes, "parsed", measurement.warnings.join("; ") || null, {
      measurement,
      reading: {
        value: measurement.weight,
        decimals: displayDecimals(measurement, this.feature),
        unit: measurement.unit,
        grams: toGrams(measurement.weight, measurement.unit),
        stable: null,
        confirmed: true,
        timestamp: packet.timestamp,
        method: packet.method,
        deviceName: packet.deviceName,
      },
    });
    return true;
  }

  private channelFor(packet: RawPacket): Channel {
    const key = `${packet.method}:${packet.channel}`;
    let channel = this.channels.get(key);
    if (!channel) {
      // Listening usually starts in the middle of a transmission.
      channel = { buffer: [], partial: true, usesTerminators: false, timer: null, last: packet };
      this.channels.set(key, channel);
    }
    return channel;
  }

  private pushStream(packet: RawPacket): void {
    const channel = this.channelFor(packet);
    const { mode, idleMs } = this.framing;
    this.stopTimer(channel);

    // Timers are throttled in background tabs, so check the gap here as well.
    if (mode === "idle" && packet.timestamp - channel.last.timestamp >= idleMs) {
      this.flushIdle(channel);
    }
    channel.last = packet;

    for (const byte of packet.bytes) {
      // Auto mode keeps runs such as CR LF with the message they end.
      if (mode === "auto") {
        const previous = channel.buffer.at(-1);
        if (previous !== undefined && isTerminator(previous) && !isTerminator(byte)) {
          this.flushDelimited(channel);
        }
      }
      channel.buffer.push(byte);
      if (endsWithDelimiter(channel.buffer, mode)) this.flushDelimited(channel);
      else if (channel.buffer.length >= MAX_MESSAGE_BYTES) this.flushIncomplete(channel);
    }

    const last = channel.buffer.at(-1);
    if (last === undefined) return;
    if (mode === "auto" && isTerminator(last)) {
      this.flushDelimited(channel);
    } else if (mode === "idle") {
      channel.timer = setTimeout(() => this.flushIdle(channel), idleMs);
    } else {
      channel.timer = setTimeout(() => this.flushIncomplete(channel), STALL_FLUSH_MS);
    }
  }

  private takeBuffer(channel: Channel): Uint8Array {
    const bytes = Uint8Array.from(channel.buffer);
    channel.buffer = [];
    return bytes;
  }

  private flushDelimited(channel: Channel): void {
    const bytes = this.takeBuffer(channel);
    // e.g. a lone LF left over from a CR LF split across chunks.
    if (bytes.every(isTerminator)) {
      this.emit(channel.last, bytes, "fragment", "Line terminator");
    } else if (channel.partial) {
      channel.partial = false;
      this.emit(channel.last, bytes, "fragment", "First message may be incomplete; not parsed");
    } else {
      this.emitParsed(channel.last, bytes, bytes);
    }
  }

  /** Idle mode: a pause ends the message, which is weaker than a delimiter. */
  private flushIdle(channel: Channel): void {
    this.stopTimer(channel);
    if (channel.buffer.length === 0) return;
    const bytes = this.takeBuffer(channel);
    if (channel.partial) {
      channel.partial = false;
      this.emit(channel.last, bytes, "fragment", "First message may be incomplete; not parsed");
    } else {
      this.emitParsed(channel.last, bytes, bytes, false);
    }
  }

  private flushIncomplete(channel: Channel): void {
    this.stopTimer(channel);
    if (channel.buffer.length === 0) return;
    const bytes = this.takeBuffer(channel);
    channel.partial = true;
    this.emit(channel.last, bytes, "fragment", "No delimiter received; not parsed");
  }

  private pushNotification(packet: RawPacket): void {
    const channel = this.channelFor(packet);
    channel.last = packet;
    const { bytes } = packet;
    const terminated = isTerminator(bytes[bytes.length - 1]);

    if (terminated) {
      const message = Uint8Array.from([...channel.buffer, ...bytes]);
      const firstWithTerminator = !channel.usesTerminators;
      channel.usesTerminators = true;
      channel.buffer = [];
      // A short first packet may be the tail of a message already under way.
      if (firstWithTerminator && channel.partial) {
        channel.partial = false;
        this.emit(packet, bytes, "fragment", "First message may be incomplete; not parsed");
        return;
      }
      this.emitParsed(packet, bytes, message);
    } else if (channel.usesTerminators || bytes.length >= BLE_DEFAULT_PAYLOAD) {
      channel.usesTerminators = true;
      channel.partial = false;
      channel.buffer.push(...bytes);
      if (channel.buffer.length >= MAX_MESSAGE_BYTES) channel.buffer = [];
      this.emit(packet, bytes, "fragment", "Part of a longer message");
    } else {
      // No terminators on this channel: each short packet is one message.
      this.emitParsed(packet, bytes, bytes);
    }
  }

  private emitParsed(
    packet: RawPacket,
    bytes: Uint8Array,
    message: Uint8Array,
    confirmed = true,
  ): void {
    if (!packet.parseable) {
      this.emit(packet, bytes, "unparsed", "Not a weight source");
      return;
    }
    if (message.length === 0) {
      this.emit(packet, bytes, "unparsed", "Empty payload");
      return;
    }
    const result = parseWeight(message, decodeText(message));
    if (!result.ok) {
      this.emit(packet, bytes, "unparsed", result.reason);
      return;
    }
    // Without a delimiter, a unit is the only sign the message is not cut short.
    if (!confirmed && result.weight.unit === null) {
      this.emit(packet, bytes, "unparsed", "No unit and no delimiter: may be incomplete");
      return;
    }
    this.emit(packet, bytes, "parsed", confirmed ? null : "Unconfirmed: ended by a pause only", {
      reading: {
        ...result.weight,
        grams: toGrams(result.weight.value, result.weight.unit),
        confirmed,
        timestamp: packet.timestamp,
        method: packet.method,
        deviceName: packet.deviceName,
      },
    });
  }

  private emit(
    packet: RawPacket,
    bytes: Uint8Array,
    status: ScaleDataEvent["status"],
    note: string | null,
    details: EventDetails = {},
  ): void {
    this.sequence += 1;
    this.onEvent({
      id: `${packet.timestamp}-${this.sequence}`,
      method: packet.method,
      channel: packet.channel,
      deviceName: packet.deviceName,
      timestamp: packet.timestamp,
      bytes,
      text: decodeText(bytes),
      reading: null,
      measurement: null,
      ...details,
      status,
      note,
    });
  }

  private stopTimer(channel: Channel): void {
    if (channel.timer !== null) clearTimeout(channel.timer);
    channel.timer = null;
  }
}
