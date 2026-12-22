// Turns an amount copied as printed ("1 234,56 €") into a normalized decimal string ("1234.56").
// Returns a string, not a float, so no rounding happens here. Never throws.
// Rule: when the format is ambiguous, fail instead of guessing.

export type DecimalSeparator = "," | ".";
export type ParseAmountOptions = { decimalSeparator?: DecimalSeparator };
export type ParseAmountResult = { ok: true; value: string } | { ok: false; reason: string };

// Currency symbols, and codes not glued to other letters (so "DT" doesn't match inside a word).
const CURRENCIES = /[€$£]|(?<![a-z])(?:EUR|USD|GBP|CHF|CAD|TND|DT|MAD|DZD|DA)(?![a-z])/gi;
// \s covers the no-break spaces too; listed explicitly for readability.
const SPACE = "[\\s\\u00A0\\u202F\\u2009]";

export function parseAmount(raw: string, opts: ParseAmountOptions = {}): ParseAmountResult {
  const result = analyze(raw, opts);
  return result.ok ? { ok: true, value: result.value } : result;
}

// The decimal separator an amount proves on its own: "1.234,56" or "12,5" prove ",",
// and so does "1.234.567" (a repeated "." can only be thousands). "1,234" proves nothing.
export function provenDecimalSeparator(raw: string): DecimalSeparator | null {
  const result = analyze(raw, {});
  if (!result.ok) return null;
  if (result.decimalSeparator) return result.decimalSeparator;
  if (result.thousandsSeparator === ".") return ",";
  if (result.thousandsSeparator === ",") return ".";
  return null;
}

// The separator proven by the invoice's other amounts, only if they all agree.
export function inferDecimalSeparator(raws: ReadonlyArray<string | null>): DecimalSeparator | undefined {
  const proven = new Set<DecimalSeparator>();
  for (const raw of raws) {
    const separator = raw === null ? null : provenDecimalSeparator(raw);
    if (separator) proven.add(separator);
  }
  return proven.size === 1 ? [...proven][0] : undefined;
}

// ---------- Internals ----------

type Analysis =
  | { ok: true; value: string; decimalSeparator: DecimalSeparator | null; thousandsSeparator: string | null }
  | { ok: false; reason: string };

function analyze(raw: string, opts: ParseAmountOptions): Analysis {
  if (raw.trim() === "") return fail("The amount is empty.");
  if (!/\d/.test(raw)) return fail("No digits in the amount.");
  if (raw.includes("%")) return fail("This is a percentage, not an amount.");

  // 1. Clean up: currencies, spaces, minus sign.
  let s = raw.replace(CURRENCIES, "").trim();
  s = s.replace(new RegExp(`(\\d)${SPACE}+(?=\\d)`, "g"), "$1'"); // space between digits = thousands ("1 234")
  s = s.replace(new RegExp(SPACE, "g"), ""); // other spaces are just padding
  s = s.replace(/\u2212/g, "-"); // Unicode minus

  let negative = false;
  if (s.startsWith("(") && s.endsWith(")")) [negative, s] = [true, s.slice(1, -1)];
  else if (s.startsWith("-")) [negative, s] = [true, s.slice(1)];
  else if (s.endsWith("-")) [negative, s] = [true, s.slice(0, -1)];

  // What remains must be digits and separators, starting and ending with a digit.
  if (!/^\d[\d.,']*$/.test(s) || !/\d$/.test(s)) {
    return fail("Unexpected characters: not a single amount.");
  }

  // 2. Find the decimal separator.
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  let decimal: DecimalSeparator | null = null;

  if (hasComma && hasDot) {
    decimal = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : "."; // the last one is the decimal
  } else if (hasComma || hasDot) {
    const sep: DecimalSeparator = hasComma ? "," : ".";
    const parts = s.split(sep);
    if (parts.length === 2) {
      // A single separator (if repeated, it's thousands: decimal stays null).
      const [intPart = "", fracPart = ""] = parts;
      if (s.includes("'") || fracPart.length !== 3 || intPart === "0") {
        decimal = sep; // apostrophe is thousands, or not 3 digits after, or "0,500"
      } else if (opts.decimalSeparator) {
        decimal = opts.decimalSeparator === sep ? sep : null;
      } else {
        return fail(`Ambiguous: "${sep}" followed by 3 digits can be decimal or thousands.`);
      }
    }
  }

  // 3. Split and check each part.
  const cut = decimal ? s.lastIndexOf(decimal) : -1;
  const intPart = cut === -1 ? s : s.slice(0, cut);
  const fracPart = cut === -1 ? "" : s.slice(cut + 1);
  if (!/^\d*$/.test(fracPart)) return fail("Invalid decimal part.");

  const thousandsChars = [...new Set(intPart.replace(/\d/g, ""))];
  if (thousandsChars.length > 1) return fail("Mixed thousands separators.");
  const thousands = thousandsChars[0] ?? null;
  if (thousands !== null) {
    const [first = "", ...rest] = intPart.split(thousands);
    if (!/^\d{1,3}$/.test(first) || rest.some((group) => !/^\d{3}$/.test(group))) {
      return fail("Invalid digit grouping.");
    }
  }

  // 4. Build the normalized string.
  const digits = intPart.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  const unsigned = fracPart ? `${digits}.${fracPart}` : digits;
  const isZero = !/[1-9]/.test(unsigned);
  return {
    ok: true,
    value: negative && !isZero ? `-${unsigned}` : unsigned,
    decimalSeparator: decimal,
    thousandsSeparator: thousands,
  };
}

function fail(reason: string): Analysis {
  return { ok: false, reason };
}
