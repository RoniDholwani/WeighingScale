export const LF = 0x0a;
export const CR = 0x0d;
export const ETX = 0x03;

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0").toUpperCase()).join(" ");
}

/**
 * Returns the bytes as text, or null if they are not readable text. STX, ETX,
 * CR, LF and TAB are accepted because scales commonly use them as framing.
 */
export function decodeText(bytes: Uint8Array): string | null {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  // Any other control character means this is binary data.
  return /[\x00\x01\x04-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/.test(text) ? null : text;
}

/** Shows framing characters instead of hiding them. */
export function visibleText(text: string): string {
  return text
    .replaceAll("\r", "\\r")
    .replaceAll("\n", "\\n")
    .replaceAll("\t", "\\t")
    .replaceAll("\x02", "<STX>")
    .replaceAll("\x03", "<ETX>");
}
