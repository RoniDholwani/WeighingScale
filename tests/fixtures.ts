/**
 * TEST FIXTURES ONLY. Every value here is made up for automated tests. None of
 * it was received from a scale, and the application never imports this file.
 */
import { ScaleDataProcessor } from "@/services/data/ScaleDataProcessor";
import type { RawPacket, ScaleDataEvent } from "@/types/scale";

export const TEST_DEVICE = "TEST FIXTURE device";

export const textBytes = (text: string) => new TextEncoder().encode(text);

/** Feeds fixture packets through a real processor and collects its events. */
export function harness(overrides: Partial<RawPacket> = {}) {
  const events: ScaleDataEvent[] = [];
  const processor = new ScaleDataProcessor((event) => events.push(event));

  const push = (data: string | number[], extra: Partial<RawPacket> = {}) =>
    processor.push({
      method: "serial",
      kind: "stream",
      channel: "serial",
      deviceName: TEST_DEVICE,
      parseable: true,
      timestamp: Date.now(),
      bytes: typeof data === "string" ? textBytes(data) : Uint8Array.from(data),
      ...overrides,
      ...extra,
    });

  return {
    events,
    processor,
    push,
    values: () => events.flatMap((event) => (event.reading ? [event.reading.value] : [])),
    received: () => events.flatMap((event) => Array.from(event.bytes)),
  };
}
