export type ConnectionMethod = "ble" | "serial" | "wifi";

/**
 * "device-selected" means a device or port was picked in the browser chooser
 * but no link is open. "connected" means a link is open; it does NOT mean the
 * device has been verified to be a weighing scale.
 */
export type ConnectionStatus =
  | "disconnected"
  | "selecting"
  | "device-selected"
  | "connecting"
  | "connected"
  | "lost"
  | "error";

export type SupportStatus = "supported" | "unsupported" | "unknown";

export interface ScaleDevice {
  id: string;
  name: string;
}

export type WeightUnit = "kg" | "g" | "lb";

export interface WeightReading {
  value: number;
  /** Decimal places to display. */
  decimals: number;
  /** null when the message carried no unit. */
  unit: WeightUnit | null;
  /** The value normalised to grams; null when the unit is unknown. */
  grams: number | null;
  /** null when the message carried no stability flag. */
  stable: boolean | null;
  /** False when only a pause in the data marked the end of the message. */
  confirmed: boolean;
  timestamp: number;
  method: ConnectionMethod;
  deviceName: string;
}

/** Decoded Bluetooth SIG Weight Measurement (0x2A9D). */
export interface WeightMeasurement {
  status: "ok" | "unsuccessful";
  /** The uint16 weight field exactly as sent. */
  rawWeight: number;
  /** null when the measurement was unsuccessful. */
  weight: number | null;
  unit: "kg" | "lb";
  /** Device local time, "YYYY-MM-DDTHH:mm:ss"; the format has no time zone. */
  timestamp: string | null;
  userId: number | "unknown" | null;
  bmi: number | null;
  height: number | null;
  heightUnit: "m" | "in" | null;
  warnings: string[];
}

/** Decoded Bluetooth SIG Weight Scale Feature (0x2A9E). */
export interface WeightScaleFeature {
  timeStampSupported: boolean;
  multipleUsersSupported: boolean;
  bmiSupported: boolean;
  /** null when not specified or reserved. */
  weightResolution: { kg: number; lb: number } | null;
  heightResolution: { m: number; in: number } | null;
}

export type FramingMode = "auto" | "cr" | "lf" | "crlf" | "etx" | "idle";

export interface SerialFraming {
  mode: FramingMode;
  /** Silence that ends a message in "idle" mode. */
  idleMs: number;
}

/**
 * Bytes exactly as delivered by a transport.
 * - stream: an arbitrary slice of a serial stream
 * - notification: one BLE notification or indication
 * - read: one BLE characteristic read
 */
export interface RawPacket {
  method: ConnectionMethod;
  kind: "stream" | "notification" | "read";
  /** Where the bytes came from, e.g. a characteristic UUID. */
  channel: string;
  deviceName: string;
  bytes: Uint8Array;
  timestamp: number;
  /** False for sources known not to carry weight, e.g. device information. */
  parseable: boolean;
}

export type DataStatus = "parsed" | "unparsed" | "fragment" | "error";

/** One row of the raw data console. */
export interface ScaleDataEvent {
  id: string;
  method: ConnectionMethod;
  channel: string;
  deviceName: string;
  timestamp: number;
  bytes: Uint8Array;
  /** null when the bytes are not readable text. */
  text: string | null;
  reading: WeightReading | null;
  measurement: WeightMeasurement | null;
  status: DataStatus;
  note: string | null;
}

export interface BleCharacteristicInfo {
  /** Unique per connection; UUIDs alone can repeat. */
  id: string;
  uuid: string;
  read: boolean;
  notify: boolean;
  indicate: boolean;
  write: boolean;
}

export interface BleServiceInfo {
  uuid: string;
  characteristics: BleCharacteristicInfo[];
  /** Set when the characteristics could not be listed. */
  error: string | null;
}

export interface WifiScaleConfig {
  transport: "http" | "websocket";
  url: string;
}

export interface ConnectionLogEntry {
  timestamp: number;
  method: ConnectionMethod;
  message: string;
}

export interface BrowserCapabilities {
  /** Web Bluetooth and Web Serial are only exposed in secure contexts. */
  secureContext: boolean;
  bluetooth: boolean;
  /** null when the browser cannot report whether an adapter is available. */
  bluetoothAdapter: boolean | null;
  serial: boolean;
  online: boolean;
  webSocket: boolean;
}
