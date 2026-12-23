import { toHex, visibleText } from "@/services/data/bytes";
import type { ConnectionLogEntry, ScaleDataEvent } from "@/types/scale";

const iso = (timestamp: number) => new Date(timestamp).toISOString();

export function buildSessionExport(
  events: readonly ScaleDataEvent[],
  errors: readonly ConnectionLogEntry[],
  now: number,
) {
  return {
    format: "scaleconnect-session",
    version: 1,
    exportedAt: iso(now),
    events: events.map((event) => ({
      time: iso(event.timestamp),
      timestampMs: event.timestamp,
      source: event.method,
      device: event.deviceName,
      channel: event.channel,
      hex: toHex(event.bytes),
      bytes: Array.from(event.bytes),
      text: event.text,
      status: event.status,
      note: event.note,
      reading: event.reading,
      measurement: event.measurement,
    })),
    connectionErrors: errors.map((error) => ({ ...error, time: iso(error.timestamp) })),
  };
}

/** One tab-separated line per message, oldest first. */
export function formatRawData(events: readonly ScaleDataEvent[]): string {
  return events
    .map((event) =>
      [
        iso(event.timestamp),
        event.method,
        event.channel,
        toHex(event.bytes),
        event.text === null ? "(binary)" : visibleText(event.text),
      ].join("\t"),
    )
    .join("\n");
}

/** Saves a file on this device. Nothing is uploaded. */
export function downloadJson(name: string, data: unknown): void {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  link.click();
  // Revoked later so the browser has time to start the download.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
