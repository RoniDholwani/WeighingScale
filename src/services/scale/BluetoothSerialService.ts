import type { ScaleDevice } from "@/types/scale";
import { BaseScaleConnection } from "./ScaleConnection";

export const BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200] as const;
export const DEFAULT_BAUD_RATE = 9600;

/** Stops a port that fails on every read from looping forever. */
const MAX_CONSECUTIVE_ERRORS = 10;

export class BluetoothSerialService extends BaseScaleConnection {
  readonly method = "serial";
  private port: SerialPort | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private readLoop: Promise<void> | null = null;
  private opening: Promise<void> | null = null;
  private closing: Promise<void> | null = null;
  private stopRequested = false;

  async selectDevice(): Promise<ScaleDevice> {
    await this.disconnect();
    // Unfiltered: lists paired Bluetooth SPP ports and any other serial port.
    this.port = await navigator.serial.requestPort();
    const device = describePort(this.port);
    this.deviceName = device.name;
    return device;
  }

  /** Opens the selected port (8 data bits, 1 stop bit, no parity). */
  async connect(baudRate: number = DEFAULT_BAUD_RATE): Promise<void> {
    const port = this.port;
    if (!port) throw new Error("No serial port is selected.");
    if (this.opening || this.readLoop) throw new Error("The port is already open or opening.");

    await this.closing;
    this.stopRequested = false;
    this.opening = port.open({ baudRate });
    try {
      await this.opening;
    } finally {
      this.opening = null;
    }
    // disconnect() was called while the port was opening; it closes the port.
    if (this.stopRequested) throw new Error("Opening the port was cancelled.");

    port.addEventListener("disconnect", this.handlePortDisconnect);
    this.readLoop = this.read(port);
  }

  /** Stops reading and closes the port. The selection is kept for reopening. */
  disconnect(): Promise<void> {
    this.closing ??= this.close().finally(() => {
      this.closing = null;
    });
    return this.closing;
  }

  /** Disconnects and drops the selected port. */
  async release(): Promise<void> {
    await this.disconnect();
    this.port = null;
  }

  private async close(): Promise<void> {
    const port = this.port;
    const wasActive = this.opening !== null || this.readLoop !== null;
    this.stopRequested = true;
    if (!port || !wasActive) return;

    await this.opening?.catch(() => {});
    port.removeEventListener("disconnect", this.handlePortDisconnect);
    // Cancelling ends the pending read() so the loop can release its lock;
    // close() fails while the stream is locked.
    await this.reader?.cancel().catch(() => {});
    await this.readLoop;
    this.readLoop = null;
    // Already closed if the device vanished.
    await port.close().catch(() => {});
  }

  private readonly handlePortDisconnect = () => {
    void this.fail("The serial device was disconnected.");
  };

  private async fail(reason: string): Promise<void> {
    if (this.stopRequested) return;
    await this.disconnect();
    this.emitLost(reason);
  }

  private async read(port: SerialPort): Promise<void> {
    let errors = 0;
    let reason = "The serial stream ended. Check the device, then open the port again.";

    // After a recoverable error (framing, parity, overrun) the port offers a
    // new stream; after a fatal one `readable` is null.
    while (!this.stopRequested && port.readable && errors < MAX_CONSECUTIVE_ERRORS) {
      const reader = port.readable.getReader();
      this.reader = reader;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          errors = 0;
          this.emitPacket({ kind: "stream", channel: "serial", bytes: value, parseable: true });
        }
      } catch (error) {
        errors += 1;
        const detail = error instanceof Error ? error.message : "unknown error";
        reason = `Reading failed: ${detail}`;
        if (port.readable && !this.stopRequested) {
          this.emitWarning(`${reason} Check the baud rate. Some data may be missing.`);
        }
      } finally {
        reader.releaseLock();
        this.reader = null;
      }
    }

    // fail() awaits this loop, so it must not be awaited here.
    if (!this.stopRequested) void this.fail(reason);
  }
}

function describePort(port: SerialPort): ScaleDevice {
  const { bluetoothServiceClassId, usbVendorId, usbProductId } = port.getInfo();
  const hex = (id: number) => id.toString(16).padStart(4, "0");

  // Web Serial does not expose the device's name.
  if (bluetoothServiceClassId !== undefined) {
    return { id: `service ${bluetoothServiceClassId}`, name: "Bluetooth serial port" };
  }
  if (usbVendorId !== undefined) {
    return { id: `USB ${hex(usbVendorId)}:${hex(usbProductId ?? 0)}`, name: "USB serial port" };
  }
  return { id: "no identifier exposed", name: "Serial port" };
}
