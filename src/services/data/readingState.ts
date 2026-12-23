import type { WeightReading } from "@/types/scale";

/** A reading older than this is no longer presented as current. */
export const STALE_AFTER_MS = 5000;

/** State of the data, kept separate from the state of the connection. */
export type ReadingState = "disconnected" | "waiting" | "unparsed" | "valid" | "stale";

export interface ReadingStateInput {
  /** When the current link opened; null when nothing is connected. */
  connectedSince: number | null;
  /** Newest message of any kind from the connected source. */
  lastDataAt: number | null;
  /** Newest message that could not be parsed. */
  lastRejectedAt: number | null;
  reading: WeightReading | null;
  now: number;
}

export function getReadingState({
  connectedSince,
  lastDataAt,
  lastRejectedAt,
  reading,
  now,
}: ReadingStateInput): ReadingState {
  if (connectedSince === null) return "disconnected";

  const fromThisLink = reading !== null && reading.timestamp >= connectedSince;
  if (!fromThisLink) {
    return lastDataAt !== null && lastDataAt >= connectedSince ? "unparsed" : "waiting";
  }
  // Something newer arrived that may have replaced this weight.
  if (lastRejectedAt !== null && lastRejectedAt > reading.timestamp) return "unparsed";
  return now - reading.timestamp > STALE_AFTER_MS ? "stale" : "valid";
}
