import { describe, expect, it } from "vitest";
import {
  WEIGHT_MEASUREMENT,
  WEIGHT_SCALE_FEATURE,
  decodeWeightMeasurement,
  decodeWeightScaleFeature,
  displayDecimals,
} from "@/services/data/weightScaleService";
import { harness } from "./fixtures";

const decode = (bytes: number[]) => decodeWeightMeasurement(Uint8Array.from(bytes));
const measurement = (bytes: number[]) => {
  const result = decode(bytes);
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

// TEST FIXTURES. 0x36B0 = 14000 counts; 2026-03-05 10:20:30.
const KG_70 = [0xb0, 0x36];
const DATE = [0xea, 0x07, 3, 5, 10, 20, 30];
const BMI_HEIGHT_SI = [0xe6, 0x00, 0xd6, 0x06]; // BMI 23.0, 1.750 m

describe("Weight Measurement (0x2A9D)", () => {
  it("decodes SI weight at 0.005 kg per count, little-endian", () => {
    expect(measurement([0x00, ...KG_70])).toMatchObject({
      status: "ok",
      rawWeight: 14000,
      weight: 70,
      unit: "kg",
      timestamp: null,
      userId: null,
      bmi: null,
      height: null,
    });
  });

  it("decodes Imperial weight at 0.01 lb per count", () => {
    expect(measurement([0x01, 0x39, 0x30])).toMatchObject({ weight: 123.45, unit: "lb" });
  });

  it("decodes the timestamp", () => {
    expect(measurement([0x02, ...KG_70, ...DATE]).timestamp).toBe("2026-03-05T10:20:30");
  });

  it("drops an impossible timestamp but keeps the weight", () => {
    const result = measurement([0x02, ...KG_70, 0xea, 0x07, 2, 30, 10, 20, 30]);
    expect(result).toMatchObject({ weight: 70, timestamp: null });
    expect(result.warnings).toHaveLength(1);
  });

  it("decodes the user ID, including unknown", () => {
    expect(measurement([0x04, ...KG_70, 3]).userId).toBe(3);
    expect(measurement([0x04, ...KG_70, 0xff]).userId).toBe("unknown");
  });

  it("decodes BMI and height in both unit systems", () => {
    expect(measurement([0x08, ...KG_70, ...BMI_HEIGHT_SI])).toMatchObject({
      bmi: 23,
      height: 1.75,
      heightUnit: "m",
    });
    expect(measurement([0x09, ...KG_70, 0xe6, 0x00, 0xb1, 0x02])).toMatchObject({
      height: 68.9,
      heightUnit: "in",
    });
  });

  it("decodes every optional field in order", () => {
    expect(measurement([0x0e, ...KG_70, ...DATE, 2, ...BMI_HEIGHT_SI])).toMatchObject({
      weight: 70,
      timestamp: "2026-03-05T10:20:30",
      userId: 2,
      bmi: 23,
      height: 1.75,
    });
  });

  it("reports an unsuccessful measurement without a weight", () => {
    expect(measurement([0x06, 0xff, 0xff, ...DATE, 1])).toMatchObject({
      status: "unsuccessful",
      weight: null,
      userId: 1,
      timestamp: "2026-03-05T10:20:30",
    });
  });

  it.each([
    ["empty", []],
    ["flags only", [0x00]],
    ["half a weight", [0x00, 0xb0]],
    ["missing timestamp", [0x02, ...KG_70]],
    ["partial BMI and height", [0x08, ...KG_70, 0xe6, 0x00]],
    ["unexplained extra bytes", [0x00, ...KG_70, 0x01]],
    ["reserved flag bits", [0x10, ...KG_70]],
    ["ASCII text", [...new TextEncoder().encode("2.450 kg")]],
  ])("rejects %s", (_name, bytes) => {
    expect(decode(bytes).ok).toBe(false);
  });
});

describe("Weight Scale Feature (0x2A9E)", () => {
  it("decodes support bits and resolutions", () => {
    // Bits 0-2 set, weight resolution 3 (0.1 kg), height resolution 3 (1 mm).
    const bits = 0b111 | (3 << 3) | (3 << 7);
    const result = decodeWeightScaleFeature(Uint8Array.from([bits & 0xff, bits >> 8, 0, 0]));
    expect(result).toMatchObject({
      ok: true,
      value: {
        timeStampSupported: true,
        multipleUsersSupported: true,
        bmiSupported: true,
        weightResolution: { kg: 0.1, lb: 0.2 },
        heightResolution: { m: 0.001, in: 0.1 },
      },
    });
  });

  it("treats zero and reserved values as not specified, and checks length", () => {
    const zero = decodeWeightScaleFeature(Uint8Array.from([0, 0, 0, 0]));
    expect(zero).toMatchObject({ ok: true, value: { weightResolution: null } });
    const reserved = decodeWeightScaleFeature(Uint8Array.from([15 << 3, 0, 0, 0]));
    expect(reserved).toMatchObject({ ok: true, value: { weightResolution: null } });
    expect(decodeWeightScaleFeature(Uint8Array.from([0])).ok).toBe(false);
  });

  it("changes display precision only, never the value", () => {
    const feature = {
      timeStampSupported: false,
      multipleUsersSupported: false,
      bmiSupported: false,
      weightResolution: { kg: 0.1, lb: 0.2 },
      heightResolution: null,
    };
    expect(displayDecimals(measurement([0x00, ...KG_70]), null)).toBe(3);
    expect(displayDecimals(measurement([0x00, ...KG_70]), feature)).toBe(1);
    // 70.005 kg is finer than the declared resolution, so nothing is hidden.
    expect(displayDecimals(measurement([0x00, 0xb1, 0x36]), feature)).toBe(3);
  });
});

describe("Weight Scale Service through the processor", () => {
  const ble = () => harness({ method: "ble", kind: "notification", channel: WEIGHT_MEASUREMENT });

  it("produces a reading with the raw bytes preserved", () => {
    const h = ble();
    h.push([0x00, ...KG_70]);
    expect(h.events[0]).toMatchObject({
      status: "parsed",
      reading: { value: 70, unit: "kg", grams: 70000, stable: null, confirmed: true },
      measurement: { rawWeight: 14000 },
    });
    expect(h.received()).toEqual([0x00, ...KG_70]);
  });

  it("applies the feature resolution until the link closes", () => {
    const h = ble();
    h.push([3 << 3, 0, 0, 0], { kind: "read", channel: WEIGHT_SCALE_FEATURE });
    h.push([0x00, ...KG_70]);
    expect(h.events[1].reading?.decimals).toBe(1);

    h.processor.close("ble");
    h.push([0x00, ...KG_70]);
    expect(h.events[2].reading?.decimals).toBe(3);
  });

  it("marks bad and unsuccessful payloads as errors without a reading", () => {
    const h = ble();
    h.push([0x02, ...KG_70]);
    h.push([0x00, 0xff, 0xff]);
    h.push([]);
    expect(h.events.map((event) => event.status)).toEqual(["error", "error", "error"]);
    expect(h.values()).toEqual([]);
  });

  it("never decodes another characteristic as a Weight Measurement", () => {
    const h = harness({ method: "ble", kind: "notification", channel: "test-fixture-other" });
    h.push([0x00, ...KG_70]);
    expect(h.values()).toEqual([]);
  });
});
