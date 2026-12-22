// Display formatting only: the data keeps exact decimal strings ("1234.56").

export const LOCALE = "fr-FR";

// The pipeline doesn't extract the currency yet, so amounts are shown without a symbol.
// Never assume EUR: pass a real ISO 4217 code here once the pipeline provides one.
export const INVOICE_CURRENCY: string | null = null;

// Keeps every decimal of the value (3 for TND), with at least `minDecimals`.
// Formats the string itself, not a float, so nothing is rounded.
export function formatAmount(value: string, currency: string | null, minDecimals = 2): string {
  const currencyDigits = currency === null ? null : currencyDecimals(currency);
  const valueDigits = value.split(".")[1]?.length ?? 0;
  const digits = Math.max(minDecimals, valueDigits, currencyDigits ?? 0);

  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    ...(currency !== null && currencyDigits !== null ? { style: "currency", currency } : {}),
  }).format(value as `${number}`);
}

// "2024-03-15" -> "15/03/2024". Built in UTC so no timezone can shift the day.
export function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  return new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

// When the pipeline ran, in the viewer's local time.
export function formatDateTime(isoDateTime: string): string {
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: "short", timeStyle: "short" }).format(new Date(isoDateTime));
}

// null for an unknown currency code, so we fall back to no symbol instead of throwing.
function currencyDecimals(currency: string): number | null {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? null;
  } catch {
    return null;
  }
}
