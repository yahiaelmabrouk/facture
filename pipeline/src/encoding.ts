// Mojibake: UTF-8 text that was decoded as Windows-1252 somewhere upstream.
//   "é" -> "Ã©", "°" -> "Â°", "œ" -> "Å“", "€" -> "â‚¬", "—" -> "â€”"
// repairEncoding() reverses it, one sequence at a time, and reports what it could not repair.
// Pure functions: no I/O, never throw.
//
// Only sequences starting with Â, Ã, Å or â are touched. Together they cover Latin-1 letters
// (é, à, °, µ...), œ/Œ/Š/Ž, and typographic punctuation and € (U+2000-U+2FFF). In real French text
// these letters are never followed by the continuation characters below, so a clean text is
// returned unchanged.

export type EncodingCheck = {
  text: string;
  repairedCount: number; // sequences decoded back to their character
  damagedCount: number; // spots we could not repair (lost bytes, replacement chars)
};

// Windows-1252 characters for bytes 0x80-0x9F (where it differs from Latin-1).
const CP1252_BYTES = new Map<string, number>([
  ["€", 0x80], ["‚", 0x82], ["ƒ", 0x83], ["„", 0x84], ["…", 0x85], ["†", 0x86], ["‡", 0x87],
  ["ˆ", 0x88], ["‰", 0x89], ["Š", 0x8a], ["‹", 0x8b], ["Œ", 0x8c], ["Ž", 0x8e], ["‘", 0x91],
  ["’", 0x92], ["“", 0x93], ["”", 0x94], ["•", 0x95], ["–", 0x96], ["—", 0x97], ["˜", 0x98],
  ["™", 0x99], ["š", 0x9a], ["›", 0x9b], ["œ", 0x9c], ["ž", 0x9e], ["Ÿ", 0x9f],
]);

// A UTF-8 continuation byte (0x80-0xBF) as it looks once decoded as Windows-1252.
// U+0080-U+009F also appear: undefined Windows-1252 bytes are often passed through as is.
const CONTINUATION = `[\\u0080-\\u00BF${[...CP1252_BYTES.keys()].join("")}]`;

// Â/Ã/Å + 1 continuation = 2-byte UTF-8 sequence; â + 2 continuations = 3-byte sequence.
const MOJIBAKE = new RegExp(`[ÂÃÅ]${CONTINUATION}|â${CONTINUATION}{2}`, "g");

// "à " is "Ã" + no-break space + space. The no-break space is often turned into a normal
// space, and double spaces are sometimes collapsed: "Ã  r" and "Ã r" are both "à r".
const A_GRAVE_LOST_NBSP = /Ã  ?(?=\p{L})/gu;

// What is left when a byte was lost, counted once per damaged spot: a replacement char or a
// box drawn for a missing glyph (with the letters around it, as in "â■¬"), a lead letter
// followed by something that is not a letter, or â + a single continuation.
const DAMAGE = new RegExp(
  `[ÂÃÅâ]?[■□▪▯\\uFFFD]+${CONTINUATION}?|[ÂÃÅ](?!\\p{L})|â(?=${CONTINUATION})`,
  "gu",
);

const utf8 = new TextDecoder("utf-8", { fatal: true });

export function repairEncoding(text: string): EncodingCheck {
  let repairedCount = 0;
  let repaired = text.replace(MOJIBAKE, (sequence) => {
    const decoded = decodeUtf8(sequence);
    if (decoded === null) return sequence;
    repairedCount++;
    return decoded;
  });

  // Only in a text proven corrupted: elsewhere "Ã " is left alone (and counted as damage).
  if (repairedCount > 0) {
    repaired = repaired.replace(A_GRAVE_LOST_NBSP, () => {
      repairedCount++;
      return "à ";
    });
  }

  const damagedCount = repaired.match(DAMAGE)?.length ?? 0;
  return { text: repaired, repairedCount, damagedCount };
}

// True when a text shows clear signs of mojibake. Two signs at least, so one odd
// character in a clean text doesn't flag it.
export function looksGarbled(text: string): boolean {
  const { repairedCount, damagedCount } = repairEncoding(text);
  return repairedCount + damagedCount >= 2;
}

// The bytes the characters stood for, decoded as UTF-8. null if they aren't valid UTF-8.
function decodeUtf8(sequence: string): string | null {
  const bytes: number[] = [];
  for (const char of sequence) {
    const code = char.codePointAt(0) ?? 0;
    const byte = code <= 0xff ? code : CP1252_BYTES.get(char);
    if (byte === undefined) return null;
    bytes.push(byte);
  }
  try {
    return utf8.decode(new Uint8Array(bytes));
  } catch {
    return null;
  }
}
