import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_MESSAGE_BYTES } from "@/services/data/ScaleDataProcessor";
import { STALE_AFTER_MS, getReadingState } from "@/services/data/readingState";
import { buildDiagnosticReport } from "@/services/diagnostics/report";
import { buildSessionExport, formatRawData } from "@/services/diagnostics/sessionExport";
import { browserFromBrands, platformFromUserAgent } from "@/services/diagnostics/environment";
import { parseServiceUuids } from "@/services/scale/bleUuids";
import type { WeightReading } from "@/types/scale";
import { TEST_DEVICE, harness } from "./fixtures";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("unusual payloads", () => {
  it("records an empty payload without parsing it", () => {
    const h = harness();
    h.push([]);
    expect(h.events[0]).toMatchObject({ status: "unparsed", note: "Empty payload" });
  });

  it("keeps binary and invalid text as bytes", () => {
    const h = harness({ method: "ble", kind: "notification", channel: "test-fixture" });
    h.push([0x32, 0x00, 0xff]);
    h.push([0xc3, 0x28]);
    expect(h.events.map((event) => event.text)).toEqual([null, null]);
    expect(h.values()).toEqual([]);
    expect(h.received()).toEqual([0x32, 0x00, 0xff, 0xc3, 0x28]);
  });

  it("chops a large unterminated payload without losing bytes", () => {
    const h = harness();
    h.push("7".repeat(MAX_MESSAGE_BYTES * 3 + 10));
    h.processor.close("serial");
    expect(h.received()).toHaveLength(MAX_MESSAGE_BYTES * 3 + 10);
    expect(h.values()).toEqual([]);
  });

  it("never parses a source marked as not carrying weight", () => {
    const h = harness({ method: "ble", kind: "read", parseable: false, channel: "test-fixture" });
    h.push("1.0");
    expect(h.values()).toEqual([]);
  });
});

describe("reading state", () => {
  const reading = { timestamp: 1000 } as WeightReading;
  const base = { connectedSince: 500, lastDataAt: null, lastRejectedAt: null, reading: null };

  it("separates the five states", () => {
    const state = (changes: object) => getReadingState({ ...base, now: 1100, ...changes });
    expect(state({ connectedSince: null, reading })).toBe("disconnected");
    expect(state({})).toBe("waiting");
    expect(state({ lastDataAt: 900 })).toBe("unparsed");
    expect(state({ reading, lastDataAt: 1000 })).toBe("valid");
    expect(state({ reading, now: 1001 + STALE_AFTER_MS })).toBe("stale");
  });

  it("does not keep a weight current after newer unreadable data", () => {
    expect(getReadingState({ ...base, reading, lastRejectedAt: 1001, now: 1100 })).toBe("unparsed");
  });

  it("does not treat a reading from an earlier link as current", () => {
    expect(getReadingState({ ...base, connectedSince: 2000, reading, now: 2001 })).toBe("waiting");
  });
});

describe("diagnostics", () => {
  it("exports raw bytes and timestamps", () => {
    const h = harness();
    h.push("x\r\n2.450 kg\r\n", { timestamp: 0 });
    const exported = buildSessionExport(h.events, [], 1000);
    expect(exported.events[1]).toMatchObject({
      time: "1970-01-01T00:00:00.000Z",
      device: TEST_DEVICE,
      hex: "32 2E 34 35 30 20 6B 67 0D 0A",
      bytes: [50, 46, 52, 53, 48, 32, 107, 103, 13, 10],
    });
    expect(formatRawData(h.events).split("\n")).toHaveLength(2);
  });

  it("says Unavailable rather than inventing values", () => {
    const idle = { status: "disconnected", device: null } as const;
    const report = buildDiagnosticReport({
      now: 0,
      environment: null,
      capabilities: null,
      connections: { ble: idle, serial: idle, wifi: idle },
      bleServices: [],
      serial: { baudRate: 9600, framing: { mode: "auto", idleMs: 150 } },
      stats: { received: 0, parsed: 0, lastMessageAt: null },
    });
    expect(report).toMatchObject({
      browser: "Unavailable",
      platform: "Unavailable",
      webSerial: "Unavailable",
      connectionType: "None",
      lastMessageAt: "Unavailable",
      serial: { device: "Unavailable", configuration: "Unavailable" },
    });
  });

  it("identifies the browser and platform", () => {
    const brands = [
      { brand: "Not;A=Brand", version: "99" },
      { brand: "Chromium", version: "143" },
      { brand: "Google Chrome", version: "143" },
    ];
    expect(browserFromBrands(brands)).toBe("Google Chrome 143");
    expect(platformFromUserAgent("Mozilla/5.0 (Linux; Android 10; K)")).toBe("Android");
    expect(platformFromUserAgent("unknown")).toBeNull();
  });

  it("validates service UUIDs", () => {
    expect(parseServiceUuids("ffe0, 0xFFF0 nope")).toEqual({
      uuids: ["0000ffe0-0000-1000-8000-00805f9b34fb", "0000fff0-0000-1000-8000-00805f9b34fb"],
      invalid: ["nope"],
    });
  });
});
