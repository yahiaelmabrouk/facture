// Our own date parser: the LLM copies the date as printed, this turns it into YYYY-MM-DD.
// The invoices are French, so a numeric date is always day/month/year: "03/06/26" is 3 June 2026.
// A month above 12 ("06/15/2026", US order) is not a real date, so it is refused rather than swapped.
// Pure function, never throws.

export type ParsedDate = { ok: true; value: string } | { ok: false; reason: string };

const MONTHS: Record<string, number> = {
  janvier: 1, janv: 1, jan: 1,
  fevrier: 2, fevr: 2, fev: 2,
  mars: 3,
  avril: 4, avr: 4,
  mai: 5,
  juin: 6,
  juillet: 7, juil: 7,
  aout: 8,
  septembre: 9, sept: 9, sep: 9,
  octobre: 10, oct: 10,
  novembre: 11, nov: 11,
  decembre: 12, dec: 12,
};

// 2024-03-15 or 2024/03/15
const ISO = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/;
// 15/03/2024, 15.03.24, 15-03-2024 (day first)
const NUMERIC = /^(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{2}|\d{4})$/;
// 15 mars 2024, 1er mars 2024, 15 janv. 24
const TEXT = /^(\d{1,2})(?:er)?\s+([a-z]+)\.?\s+(\d{2}|\d{4})$/;

export function parseDate(raw: string): ParsedDate {
  const input = normalize(raw);

  const iso = ISO.exec(input);
  if (iso) return build(raw, Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const numeric = NUMERIC.exec(input);
  if (numeric) return build(raw, fullYear(numeric[3]!), Number(numeric[2]), Number(numeric[1]));

  const text = TEXT.exec(input);
  if (text) {
    const month = MONTHS[text[2]!];
    if (month === undefined) return refuse(raw, "unknown month name");
    return build(raw, fullYear(text[3]!), month, Number(text[1]));
  }

  return refuse(raw, "date format not recognized");
}

// Lower case, accents removed ("Décembre" -> "decembre"), spaces collapsed, a leading "le" dropped.
function normalize(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^le /, "");
}

// Two-digit years: 00-69 -> 2000-2069, 70-99 -> 1970-1999 (the usual %y convention).
function fullYear(digits: string): number {
  const year = Number(digits);
  if (digits.length === 4) return year;
  return year < 70 ? 2000 + year : 1900 + year;
}

function build(raw: string, year: number, month: number, day: number): ParsedDate {
  const date = new Date(Date.UTC(year, month - 1, day));
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  if (!real) return refuse(raw, "not a real date (day/month/year)");
  return { ok: true, value: `${year}-${pad(month)}-${pad(day)}` };
}

function refuse(raw: string, why: string): ParsedDate {
  return { ok: false, reason: `Printed date "${raw}": ${why}` };
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
