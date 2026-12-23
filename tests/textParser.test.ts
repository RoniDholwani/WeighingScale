import { describe, expect, it } from "vitest";
import { decodeText } from "@/services/data/bytes";
import { parseWeight, toGrams } from "@/services/data/weightParser";
import { textBytes } from "./fixtures";

const parse = (text: string) => parseWeight(textBytes(text), decodeText(textBytes(text)));

describe("generic text parser", () => {
  it.each([
    ["2.450", 2.45, null, null],
    ["2.450 kg", 2.45, "kg", null],
    ["WT: 2.450 KG", 2.45, "kg", null],
    ["ST,GS,2.450kg", 2.45, "kg", true],
    ["US,GS,+  2.450kg\r\n", 2.45, "kg", false],
    ["ST,NT,-  0.015kg", -0.015, "kg", true],
    ["NT 2.450", 2.45, null, null],
    ["2450 g", 2450, "g", null],
    ["00002.450 kg", 2.45, "kg", null],
    ["\x022.450 kg\x03", 2.45, "kg", null],
    ["-0.500 kg", -0.5, "kg", null],
  ])("accepts %j", (input, value, unit, stable) => {
    expect(parse(input)).toMatchObject({ ok: true, weight: { value, unit, stable } });
  });

  it.each([
    "",
    "12345",
    "2",
    "-2.450",
    "- 5",
    "v1.0.3",
    "HC-05",
    "2.450 lbs",
    "2,450 kg",
    "2.450 3.100",
    "2.450 kg 2.450 kg",
    "2.450\r\nkg",
    "2..450 kg",
    ".450 kg",
    "2. kg",
    "NT2.450",
    "ST,GS,",
    "OL",
    "kg",
    "--2.450 kg",
  ])("rejects %j", (input) => {
    expect(parse(input).ok).toBe(false);
  });

  it("normalises to grams and keeps the original unit", () => {
    expect(toGrams(2.45, "kg")).toBe(2450);
    expect(toGrams(2450, "g")).toBe(2450);
    expect(toGrams(1, "lb")).toBe(453.59237);
    expect(toGrams(2.45, null)).toBeNull();
  });
});
