import type { FramingMode, SerialFraming } from "@/types/scale";
import { CR, ETX, LF } from "./bytes";

export const DEFAULT_FRAMING: SerialFraming = { mode: "auto", idleMs: 150 };
export const MIN_IDLE_MS = 20;
export const MAX_IDLE_MS = 2000;

export const FRAMING_OPTIONS: readonly { mode: FramingMode; label: string }[] = [
  { mode: "auto", label: "Auto (CR, LF or ETX)" },
  { mode: "cr", label: "CR delimiter" },
  { mode: "lf", label: "LF delimiter" },
  { mode: "crlf", label: "CR LF delimiter" },
  { mode: "etx", label: "ETX delimiter" },
  { mode: "idle", label: "Idle timeout (no delimiter)" },
];

export const isTerminator = (byte: number) => byte === CR || byte === LF || byte === ETX;

/** Whether the buffered bytes end with the delimiter of a delimiter mode. */
export function endsWithDelimiter(buffer: number[], mode: FramingMode): boolean {
  const last = buffer.at(-1);
  switch (mode) {
    case "cr":
      return last === CR;
    case "lf":
      return last === LF;
    case "crlf":
      return last === LF && buffer.at(-2) === CR;
    case "etx":
      return last === ETX;
    default:
      return false;
  }
}
