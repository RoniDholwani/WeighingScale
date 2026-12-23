import type { WeightUnit } from "@/types/scale";

export interface ParsedWeight {
  value: number;
  decimals: number;
  unit: WeightUnit | null;
  stable: boolean | null;
}

export type ParseResult =
  | { ok: true; weight: ParsedWeight }
  | { ok: false; reason: string };

/**
 * One scale protocol. To support the client's scale, implement this and put it
 * first in PARSERS; the connection services do not change.
 */
export interface WeightParser {
  name: string;
  /** Returns null if the message is not in this parser's format. */
  parse(message: Uint8Array, text: string | null): ParseResult | null;
}

/**
 * The whole message must match. Searching for "any number" would turn model
 * names, counters or battery levels into weights.
 */
const GENERIC_PATTERN =
  /^(?:(?<stability>ST|US) *, *)?(?:(?<mode>GS|NT)(?: *, *| +)|(?<label>WT) *: *)?(?:(?<sign>[+-]) *)?(?<digits>\d{1,7}(?:\.\d{1,4})?) *(?<unit>kg|g)?$/i;

export const genericTextParser: WeightParser = {
  name: "generic-text",
  parse(_message, text) {
    if (text === null) return null;
    // Framing bytes and line ends may surround a message, never split it.
    const body = text.replace(/^[\x02\s]+|[\x03\s]+$/g, "").replaceAll("\t", " ");
    const match = GENERIC_PATTERN.exec(body);
    if (!match?.groups) return null;

    const { stability, mode, label, sign, digits, unit } = match.groups;
    const labelled = Boolean(unit || stability || mode || label);
    // A bare integer could be anything.
    if (!digits.includes(".") && !labelled) {
      return { ok: false, reason: "Number without decimal point, unit or label is ambiguous" };
    }
    if (sign === "-" && !labelled) {
      return { ok: false, reason: "Negative number without unit or label is ambiguous" };
    }

    return {
      ok: true,
      weight: {
        value: Number(`${sign ?? ""}${digits}`),
        decimals: digits.split(".")[1]?.length ?? 0,
        unit: unit ? (unit.toLowerCase() as WeightUnit) : null,
        stable: stability ? stability.toUpperCase() === "ST" : null,
      },
    };
  },
};

export const PARSERS: readonly WeightParser[] = [genericTextParser];

export function parseWeight(message: Uint8Array, text: string | null): ParseResult {
  for (const parser of PARSERS) {
    const result = parser.parse(message, text);
    if (result) return result;
  }
  return {
    ok: false,
    reason: text === null ? "Binary data: no parser for this protocol" : "Format not recognised",
  };
}

const GRAMS_PER_UNIT: Record<WeightUnit, number> = { g: 1, kg: 1000, lb: 453.59237 };

export function toGrams(value: number, unit: WeightUnit | null): number | null {
  // Rounded to a microgram to drop floating point noise.
  return unit === null ? null : Math.round(value * GRAMS_PER_UNIT[unit] * 1e6) / 1e6;
}
