/**
 * Decoders for the Bluetooth SIG Weight Scale Service 1.0.1. Field resolutions
 * come from the GATT Specification Supplement. All fields are little-endian.
 */
import type { WeightMeasurement, WeightScaleFeature } from "@/types/scale";

const BASE_SUFFIX = "-0000-1000-8000-00805f9b34fb";
export const WEIGHT_SCALE_SERVICE = `0000181d${BASE_SUFFIX}`;
export const WEIGHT_MEASUREMENT = `00002a9d${BASE_SUFFIX}`;
export const WEIGHT_SCALE_FEATURE = `00002a9e${BASE_SUFFIX}`;

const FLAG_IMPERIAL = 0x01;
const FLAG_TIMESTAMP = 0x02;
const FLAG_USER_ID = 0x04;
const FLAG_BMI_HEIGHT = 0x08;
const RESERVED_FLAGS = 0xf0;

const UNSUCCESSFUL = 0xffff;
const UNKNOWN_USER = 0xff;

export type Decoded<T> = { ok: true; value: T } | { ok: false; error: string };

export function decodeWeightMeasurement(bytes: Uint8Array): Decoded<WeightMeasurement> {
  if (bytes.length < 3) {
    return { ok: false, error: `Incomplete Weight Measurement: ${bytes.length} of at least 3 bytes` };
  }
  const flags = bytes[0];
  if (flags & RESERVED_FLAGS) {
    // Unknown fields would shift everything after them.
    return { ok: false, error: "Invalid Weight Measurement: reserved flag bits are set" };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const imperial = (flags & FLAG_IMPERIAL) !== 0;
  const rawWeight = view.getUint16(1, true);
  const unsuccessful = rawWeight === UNSUCCESSFUL;
  const hasTimestamp = (flags & FLAG_TIMESTAMP) !== 0;
  const hasUser = (flags & FLAG_USER_ID) !== 0;
  // An unsuccessful measurement must not carry BMI and height.
  const hasBodyFields = (flags & FLAG_BMI_HEIGHT) !== 0;

  const expected =
    3 + (hasTimestamp ? 7 : 0) + (hasUser ? 1 : 0) + (hasBodyFields && !unsuccessful ? 4 : 0);
  const lengthOk =
    bytes.length === expected ||
    // Tolerated: BMI and height padded onto an unsuccessful measurement.
    (unsuccessful && hasBodyFields && bytes.length === expected + 4);
  if (!lengthOk) {
    const kind = bytes.length < expected ? "Incomplete" : "Invalid";
    return {
      ok: false,
      error: `${kind} Weight Measurement: flags require ${expected} bytes, got ${bytes.length}`,
    };
  }

  const measurement: WeightMeasurement = {
    status: unsuccessful ? "unsuccessful" : "ok",
    rawWeight,
    // 0.01 lb or 0.005 kg per count. Written as integer division to stay exact.
    weight: unsuccessful ? null : imperial ? rawWeight / 100 : (rawWeight * 5) / 1000,
    unit: imperial ? "lb" : "kg",
    timestamp: null,
    userId: null,
    bmi: null,
    height: null,
    heightUnit: null,
    warnings: [],
  };

  let offset = 3;
  if (hasTimestamp) {
    measurement.timestamp = decodeDateTime(view, offset);
    if (measurement.timestamp === null) measurement.warnings.push("Invalid timestamp ignored");
    offset += 7;
  }
  if (hasUser) {
    const id = view.getUint8(offset);
    measurement.userId = id === UNKNOWN_USER ? "unknown" : id;
    offset += 1;
  }
  if (hasBodyFields && !unsuccessful) {
    measurement.bmi = view.getUint16(offset, true) / 10;
    const height = view.getUint16(offset + 2, true);
    measurement.height = imperial ? height / 10 : height / 1000;
    measurement.heightUnit = imperial ? "in" : "m";
  }

  return { ok: true, value: measurement };
}

function decodeDateTime(view: DataView, offset: number): string | null {
  const year = view.getUint16(offset, true);
  const [month, day, hours, minutes, seconds] = [2, 3, 4, 5, 6].map((index) =>
    view.getUint8(offset + index),
  );
  const valid =
    year >= 1582 &&
    year <= 9999 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= new Date(Date.UTC(year, month, 0)).getUTCDate() &&
    hours <= 23 &&
    minutes <= 59 &&
    seconds <= 59;
  if (!valid) return null;

  const pad = (value: number) => String(value).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}T${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

// Indexed by the field value; 0 means "not specified".
const WEIGHT_RESOLUTIONS = [
  null,
  { kg: 0.5, lb: 1 },
  { kg: 0.2, lb: 0.5 },
  { kg: 0.1, lb: 0.2 },
  { kg: 0.05, lb: 0.1 },
  { kg: 0.02, lb: 0.05 },
  { kg: 0.01, lb: 0.02 },
  { kg: 0.005, lb: 0.01 },
];
const HEIGHT_RESOLUTIONS = [
  null,
  { m: 0.01, in: 1 },
  { m: 0.005, in: 0.5 },
  { m: 0.001, in: 0.1 },
];

export function decodeWeightScaleFeature(bytes: Uint8Array): Decoded<WeightScaleFeature> {
  if (bytes.length !== 4) {
    return { ok: false, error: `Invalid Weight Scale Feature: expected 4 bytes, got ${bytes.length}` };
  }
  const bits = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  return {
    ok: true,
    value: {
      timeStampSupported: (bits & 0x01) !== 0,
      multipleUsersSupported: (bits & 0x02) !== 0,
      bmiSupported: (bits & 0x04) !== 0,
      weightResolution: WEIGHT_RESOLUTIONS[(bits >>> 3) & 0x0f] ?? null,
      heightResolution: HEIGHT_RESOLUTIONS[(bits >>> 7) & 0x07] ?? null,
    },
  };
}

/**
 * The resolution in the Feature value is informational: it never changes what
 * one count is worth. It only decides how many decimals to show, and is ignored
 * if the value is finer than the device claims.
 */
export function displayDecimals(
  measurement: WeightMeasurement,
  feature: WeightScaleFeature | null,
): number {
  const exact = measurement.unit === "kg" ? 3 : 2;
  const resolution = feature?.weightResolution?.[measurement.unit];
  if (!resolution || measurement.weight === null) return exact;

  const steps = measurement.weight / resolution;
  if (Math.abs(steps - Math.round(steps)) > 1e-6) return exact;
  return String(resolution).split(".")[1]?.length ?? 0;
}
