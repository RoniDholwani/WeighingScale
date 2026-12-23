"use client";

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_FRAMING } from "@/services/data/framing";
import { ScaleDataProcessor } from "@/services/data/ScaleDataProcessor";
import { WEIGHT_SCALE_FEATURE } from "@/services/data/weightScaleService";
import { BluetoothLEService } from "@/services/scale/BluetoothLEService";
import { parseServiceUuids } from "@/services/scale/bleUuids";
import {
  BluetoothSerialService,
  DEFAULT_BAUD_RATE,
} from "@/services/scale/BluetoothSerialService";
import type {
  BleServiceInfo,
  ConnectionLogEntry,
  ConnectionMethod,
  ConnectionStatus,
  ScaleDataEvent,
  ScaleDevice,
  SerialFraming,
  WeightReading,
} from "@/types/scale";

export interface ConnectionState {
  status: ConnectionStatus;
  device: ScaleDevice | null;
  message: string | null;
}

export const EVENT_LIMITS = [100, 300, 1000, 5000] as const;
const DEFAULT_EVENT_LIMIT = 300;
const MAX_LOG_ENTRIES = 100;

/** Totals since the page was loaded; clearing the console keeps them. */
export interface SessionStats {
  received: number;
  parsed: number;
  lastMessageAt: number | null;
}

const IDLE: ConnectionState = { status: "disconnected", device: null, message: null };

function errorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  if (error.name === "SecurityError") {
    return `The browser blocked this operation: ${error.message}`;
  }
  if (error.name === "NetworkError") {
    return `Could not connect: ${error.message} Check that the device is on, in range and not in use by another app.`;
  }
  return error.message || fallback;
}

export function useScaleConnections() {
  const [connections, setConnections] = useState<Record<ConnectionMethod, ConnectionState>>({
    ble: IDLE,
    serial: IDLE,
    wifi: IDLE,
  });
  const [events, setEvents] = useState<ScaleDataEvent[]>([]);
  const [eventLimit, setEventLimit] = useState<number>(DEFAULT_EVENT_LIMIT);
  const [stats, setStats] = useState<SessionStats>({
    received: 0,
    parsed: 0,
    lastMessageAt: null,
  });
  const [errorLog, setErrorLog] = useState<ConnectionLogEntry[]>([]);
  const [connectedSince, setConnectedSince] = useState<
    Partial<Record<ConnectionMethod, number>>
  >({});
  const [lastData, setLastData] = useState<Partial<Record<ConnectionMethod, number>>>({});
  const [framing, setFraming] = useState<SerialFraming>(DEFAULT_FRAMING);
  // Kept apart from `events`, so clearing the console keeps the live weight.
  const [latestReading, setLatestReading] = useState<WeightReading | null>(null);
  /** Time of the newest message that was rejected or reported an error. */
  const [lastRejected, setLastRejected] = useState<Partial<Record<ConnectionMethod, number>>>({});

  const [bleServices, setBleServices] = useState<BleServiceInfo[]>([]);
  const [subscribed, setSubscribed] = useState<string[]>([]);
  const [bleBusy, setBleBusy] = useState(false);
  const [bleNotice, setBleNotice] = useState<string | null>(null);
  const [extraUuids, setExtraUuids] = useState("");
  const [baudRate, setBaudRate] = useState<number>(DEFAULT_BAUD_RATE);

  // Constructing these touches no browser API, so it is SSR-safe.
  const [ble] = useState(() => new BluetoothLEService());
  const [serial] = useState(() => new BluetoothSerialService());
  const [processor] = useState(
    () =>
      new ScaleDataProcessor((event) => {
        // Trimmed to the chosen limit on the next render.
        setEvents((previous) => [...previous, event].slice(-EVENT_LIMITS.at(-1)!));
        setStats((previous) => ({
          received: previous.received + 1,
          parsed: previous.parsed + (event.reading ? 1 : 0),
          lastMessageAt: event.timestamp,
        }));
        // Device information and capability reads are not weighing data.
        if (event.note !== "Not a weight source" && event.channel !== WEIGHT_SCALE_FEATURE) {
          setLastData((previous) => ({ ...previous, [event.method]: event.timestamp }));
        }
        if (event.reading) setLatestReading(event.reading);
        else if (
          event.status === "error" ||
          (event.status === "unparsed" && event.note !== "Not a weight source")
        ) {
          setLastRejected((previous) => ({ ...previous, [event.method]: event.timestamp }));
        }
      }),
  );

  const patch = useCallback((method: ConnectionMethod, changes: Partial<ConnectionState>) => {
    setConnections((previous) => ({
      ...previous,
      [method]: { ...previous[method], ...changes },
    }));
  }, []);

  /** Shows a connection problem and keeps it for the diagnostic export. */
  const report = useCallback(
    (method: ConnectionMethod, message: string, status?: ConnectionStatus) => {
      patch(method, status ? { status, message } : { message });
      setErrorLog((previous) =>
        [...previous, { timestamp: Date.now(), method, message }].slice(-MAX_LOG_ENTRIES),
      );
    },
    [patch],
  );

  const markConnected = useCallback((method: ConnectionMethod) => {
    setConnectedSince((previous) => ({ ...previous, [method]: Date.now() }));
  }, []);

  const resetBlePanel = useCallback(() => {
    setBleServices([]);
    setSubscribed([]);
    setBleNotice(null);
  }, []);

  useEffect(() => {
    const unsubscribers = [ble, serial].map((service) =>
      service.subscribe({
        onPacket: (packet) => processor.push(packet),
        onWarning: (message) => {
          processor.markGap(service.method);
          report(service.method, message);
        },
        onLost: (reason) => {
          processor.close(service.method);
          report(service.method, reason, "lost");
          if (service.method === "ble") resetBlePanel();
        },
      }),
    );
    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe());
      void ble.disconnect();
      void serial.release();
      processor.dispose();
    };
  }, [ble, serial, processor, report, resetBlePanel]);

  /** Opens the GATT link to the device already chosen. */
  const openBle = useCallback(
    async (device: ScaleDevice) => {
      processor.close("ble");
      resetBlePanel();
      patch("ble", { status: "connecting", device, message: null });
      // Stamped before connecting so data read during discovery counts.
      markConnected("ble");
      try {
        await ble.connect();
        setBleServices(ble.services);
        patch("ble", { status: "connected" });
      } catch (error) {
        const message = errorMessage(error, "Connection failed.");
        // Ignore the failure if the user cancelled or loss was already reported.
        setConnections((previous) =>
          previous.ble.status === "connecting"
            ? { ...previous, ble: { status: "error", device, message } }
            : previous,
        );
        setErrorLog((previous) =>
          [...previous, { timestamp: Date.now(), method: "ble" as const, message }].slice(
            -MAX_LOG_ENTRIES,
          ),
        );
      }
    },
    [ble, markConnected, patch, processor, resetBlePanel],
  );

  /** Chooser, then GATT connection and discovery. */
  const connectBle = useCallback(async () => {
    const { uuids, invalid } = parseServiceUuids(extraUuids);
    if (invalid.length > 0) {
      patch("ble", { message: `Not a valid service UUID: ${invalid.join(", ")}` });
      return;
    }

    processor.close("ble");
    resetBlePanel();
    patch("ble", { ...IDLE, status: "selecting" });
    let device: ScaleDevice;
    try {
      // Must be the first await, to stay within the click's user gesture.
      device = await ble.selectDevice(uuids);
    } catch (error) {
      // The chooser rejects with NotFoundError when the user cancels.
      if (error instanceof DOMException && error.name === "NotFoundError") {
        patch("ble", { ...IDLE, message: "No device was selected." });
      } else {
        report("ble", errorMessage(error, "Device selection failed."), "error");
      }
      return;
    }

    await openBle(device);
  }, [ble, extraUuids, openBle, patch, processor, report, resetBlePanel]);

  const disconnectBle = useCallback(async () => {
    patch("ble", IDLE);
    resetBlePanel();
    await ble.disconnect();
    processor.close("ble");
  }, [ble, patch, processor, resetBlePanel]);

  /** Runs one GATT operation; the browser rejects overlapping ones. */
  const runBle = useCallback(async (operation: () => Promise<void>) => {
    setBleBusy(true);
    setBleNotice(null);
    try {
      await operation();
    } catch (error) {
      setBleNotice(errorMessage(error, "The Bluetooth operation failed."));
    } finally {
      setBleBusy(false);
    }
  }, []);

  const readCharacteristic = useCallback(
    (id: string) => runBle(() => ble.read(id)),
    [ble, runBle],
  );

  const startNotifications = useCallback(
    (id: string) =>
      runBle(async () => {
        await ble.startNotifications(id);
        setSubscribed((previous) => [...previous, id]);
      }),
    [ble, runBle],
  );

  const stopNotifications = useCallback(
    (id: string) =>
      runBle(async () => {
        setSubscribed((previous) => previous.filter((item) => item !== id));
        await ble.stopNotifications(id);
      }),
    [ble, runBle],
  );

  const chooseSerialPort = useCallback(async () => {
    patch("serial", { ...IDLE, status: "selecting" });
    try {
      const device = await serial.selectDevice();
      patch("serial", {
        status: "device-selected",
        device,
        message: "Set the baud rate, then open the port.",
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotFoundError") {
        patch("serial", { ...IDLE, message: "No port was selected." });
      } else {
        report("serial", errorMessage(error, "Port selection failed."), "error");
      }
    }
  }, [serial, patch, report]);

  const openSerialPort = useCallback(async () => {
    processor.close("serial");
    patch("serial", { status: "connecting", message: null });
    markConnected("serial");
    try {
      await serial.connect(baudRate);
      patch("serial", { status: "connected", message: `Port open at ${baudRate} baud (8N1).` });
    } catch (error) {
      const message = errorMessage(error, "Could not open the port.");
      setConnections((previous) =>
        previous.serial.status === "connecting"
          ? { ...previous, serial: { ...previous.serial, status: "error", message } }
          : previous,
      );
      setErrorLog((previous) =>
        [...previous, { timestamp: Date.now(), method: "serial" as const, message }].slice(
          -MAX_LOG_ENTRIES,
        ),
      );
    }
  }, [serial, baudRate, markConnected, patch, processor]);
  /** Closes an open port; if it is already closed, drops the selection. */
  const disconnectSerial = useCallback(async () => {
    const { status } = connections.serial;
    if (status === "connected" || status === "connecting") {
      await serial.disconnect();
      processor.close("serial");
      patch("serial", {
        status: "device-selected",
        message: "Port closed. You can change the baud rate and open it again.",
      });
    } else {
      await serial.release();
      patch("serial", IDLE);
    }
  }, [connections.serial, serial, patch, processor]);

  const clearEvents = useCallback(() => setEvents([]), []);

  const changeFraming = useCallback(
    (next: SerialFraming) => {
      processor.setSerialFraming(next);
      setFraming(next);
    },
    [processor],
  );

  return {
    connections,
    events: events.length > eventLimit ? events.slice(-eventLimit) : events,
    eventLimit,
    setEventLimit: (limit: number) => {
      setEventLimit(limit);
      setEvents((previous) => previous.slice(-limit));
    },
    stats,
    errorLog,
    connectedSince,
    lastData,
    latestReading,
    lastRejected,
    clearEvents,
    ble: {
      services: bleServices,
      subscribed,
      busy: bleBusy,
      notice: bleNotice,
      extraUuids,
      setExtraUuids,
      connect: connectBle,
      reconnect: openBle,
      disconnect: disconnectBle,
      read: readCharacteristic,
      startNotifications,
      stopNotifications,
    },
    serial: {
      baudRate,
      setBaudRate,
      framing,
      setFraming: changeFraming,
      choosePort: chooseSerialPort,
      openPort: openSerialPort,
      disconnect: disconnectSerial,
    },
  };
}
