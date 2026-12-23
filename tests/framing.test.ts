import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STALL_FLUSH_MS } from "@/services/data/ScaleDataProcessor";
import type { FramingMode } from "@/types/scale";
import { harness, textBytes } from "./fixtures";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function serial(mode: FramingMode, idleMs = 150) {
  const h = harness();
  h.processor.setSerialFraming({ mode, idleMs });
  return h;
}

/** The first message after listening starts is shown but never parsed. */
const skipFirst = (h: ReturnType<typeof serial>, end: string) => h.push(`9.999 kg${end}`);

describe.each([
  ["cr", "\r"],
  ["lf", "\n"],
  ["crlf", "\r\n"],
  ["etx", "\x03"],
  ["auto", "\r\n"],
] as const)("%s framing", (mode, end) => {
  it("parses messages, including several in one chunk", () => {
    const h = serial(mode);
    skipFirst(h, end);
    h.push(`1.000 kg${end}2.000 kg${end}3.000 kg${end}`);
    expect(h.values()).toEqual([1, 2, 3]);
  });

  it("joins a message split at every byte and keeps all bytes", () => {
    const h = serial(mode);
    const stream = `9.999 kg${end}2.450 kg${end}`;
    for (const char of stream) h.push(char);
    expect(h.values()).toEqual([2.45]);
    expect(h.received()).toEqual(Array.from(textBytes(stream)));
  });

  it("does not parse a message that never ends", () => {
    const h = serial(mode);
    skipFirst(h, end);
    h.push("2.4");
    vi.advanceTimersByTime(STALL_FLUSH_MS);
    h.push(`50 kg${end}`);
    // Neither half is a weight, including the tail "50 kg".
    expect(h.values()).toEqual([]);
    expect(h.events.map((event) => event.status).slice(1)).toEqual(["fragment", "fragment"]);
  });
});

describe("delimiter modes", () => {
  it("CR LF mode does not split on a lone CR", () => {
    const h = serial("crlf");
    h.push("x\r\n2.450 kg\r");
    expect(h.events).toHaveLength(1);
    h.push("\n");
    expect(h.values()).toEqual([2.45]);
  });

  it("LF mode tolerates the CR before it", () => {
    const h = serial("lf");
    h.push("x\n2.450 kg\r\n");
    expect(h.values()).toEqual([2.45]);
  });
});

describe("idle-timeout framing", () => {
  it("waits for the whole quiet period before ending a message", () => {
    const h = serial("idle", 150);
    h.push("9.999 kg");
    vi.advanceTimersByTime(150);
    h.push("2.4");
    vi.advanceTimersByTime(149);
    h.push("50 kg");
    vi.advanceTimersByTime(149);
    expect(h.events).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(h.values()).toEqual([2.45]);
    expect(h.events[1].reading?.confirmed).toBe(false);
  });

  it("uses the configured timeout", () => {
    const h = serial("idle", 500);
    h.push("2.450 kg");
    vi.advanceTimersByTime(499);
    expect(h.events).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(h.events).toHaveLength(1);
  });

  it("separates consecutive messages even if the timer is delayed", () => {
    const h = serial("idle", 150);
    h.push("9.999 kg", { timestamp: 0 });
    // The clock moved on but no timer ran, as in a throttled background tab.
    h.push("1.000 kg", { timestamp: 400 });
    h.push("2.000 kg", { timestamp: 800 });
    vi.advanceTimersByTime(150);
    expect(h.values()).toEqual([1, 2]);
  });

  it("does not confirm two messages that arrived without a gap", () => {
    const h = serial("idle");
    h.push("x");
    vi.advanceTimersByTime(150);
    h.push("1.000 kg");
    h.push("2.000 kg");
    vi.advanceTimersByTime(150);
    expect(h.values()).toEqual([]);
  });

  it("does not parse an unterminated number without a unit", () => {
    const h = serial("idle");
    h.push("x");
    vi.advanceTimersByTime(150);
    h.push("2.45");
    vi.advanceTimersByTime(150);
    expect(h.values()).toEqual([]);
    expect(h.events[1].status).toBe("unparsed");
  });

  it("flushes buffered bytes unparsed when the mode changes or the link closes", () => {
    const h = serial("idle");
    h.push("2.4");
    h.processor.setSerialFraming({ mode: "cr", idleMs: 150 });
    h.push("50 kg\r");
    h.push("3.0");
    h.processor.close("serial");
    expect(h.values()).toEqual([]);
    expect(h.events).toHaveLength(3);
    expect(vi.getTimerCount()).toBe(0);
  });
});
