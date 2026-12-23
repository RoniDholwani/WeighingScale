const BASE_SUFFIX = "-0000-1000-8000-00805f9b34fb";

const sig = (short: string) => `0000${short}${BASE_SUFFIX}`;

/**
 * Services requested on every connection. These are Bluetooth SIG standard
 * services and widely used serial-over-BLE module services. None is assumed to
 * exist, and none is specific to a scale maker.
 */
export const DEFAULT_OPTIONAL_SERVICES: readonly { uuid: string; label: string }[] = [
  { uuid: sig("181d"), label: "Weight Scale" },
  { uuid: sig("181b"), label: "Body Composition" },
  { uuid: sig("180a"), label: "Device Information" },
  { uuid: sig("180f"), label: "Battery" },
  { uuid: sig("ffe0"), label: "Serial module (FFE0)" },
  { uuid: sig("fff0"), label: "Serial module (FFF0)" },
  { uuid: "6e400001-b5a3-f393-e0a9-e50e24dcca9e", label: "Nordic UART" },
  { uuid: "49535343-fe7d-4ae5-8fa9-9fafd205e455", label: "Microchip UART" },
];

/** Standard services whose values are never a live weight. */
export const NON_WEIGHT_SERVICES: ReadonlySet<string> = new Set(
  ["1800", "1801", "180a", "180f"].map(sig),
);

/** Accepts "ffe0", "0xFFE0", 8 hex digits or a full 128-bit UUID. */
export function parseServiceUuids(input: string): { uuids: string[]; invalid: string[] } {
  const uuids: string[] = [];
  const invalid: string[] = [];

  for (const token of input.split(/[\s,;]+/).filter(Boolean)) {
    const value = token.toLowerCase().replace(/^0x/, "");
    if (/^[0-9a-f]{4}$/.test(value)) uuids.push(sig(value));
    else if (/^[0-9a-f]{8}$/.test(value)) uuids.push(`${value}${BASE_SUFFIX}`);
    else if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)) uuids.push(value);
    else invalid.push(token);
  }

  return { uuids, invalid };
}
