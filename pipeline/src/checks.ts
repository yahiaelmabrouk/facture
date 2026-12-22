import Decimal from "decimal.js";
import type { AmountField, CheckResult, ExtractedInvoice } from "./schema";

// Business checks on the extracted amounts. Pure functions: no I/O, never throw.
// Exact decimal arithmetic (decimal.js), never floats: 0.1 + 0.2 must be 0.3.
// A check with a null input is left out: null is never treated as 0.

// French VAT rates in percent (standard, intermediate, reduced), by the date they took effect.
// An invoice is checked against the rates on its own date: a 2009 invoice at 19.6% is correct.
// Oldest first. The 2.1% super-reduced rate is left out on purpose (flagged for review).
export const VAT_PERIODS: readonly { from: string; rates: readonly number[] }[] = [
  { from: "1995-08-01", rates: [20.6, 5.5] },
  { from: "2000-04-01", rates: [19.6, 5.5] },
  { from: "2012-01-01", rates: [19.6, 7, 5.5] },
  { from: "2014-01-01", rates: [20, 10, 5.5] },
];

// The rates on a YYYY-MM-DD date. Unknown date: today's rates. Before the table: null (not checked).
export function vatRatesOn(date: string | null): readonly number[] | null {
  const current = VAT_PERIODS.at(-1)!.rates;
  if (date === null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return current;
  let rates: readonly number[] | null = null;
  for (const period of VAT_PERIODS) if (period.from <= date) rates = period.rates; // ISO dates compare as strings
  return rates;
}

// Rounding allowance: printed amounts are rounded, so allow 1 cent per line, at least 2 cents.
export function tolerance(lineCount: number): Decimal {
  return Decimal.max("0.02", new Decimal("0.01").times(lineCount));
}

export function runChecks(invoice: ExtractedInvoice): CheckResult[] {
  const checks = [
    checkLineTotals(invoice),
    checkLineItemsSum(invoice),
    checkHtLteTtc(invoice),
    checkVatRatePlausible(invoice),
  ];
  return checks.filter((check): check is CheckResult => check !== null);
}

type Line = ExtractedInvoice["lineItems"][number];
type LineTotalMismatch = { number: number; label: string; computed: Decimal; printed: Decimal };

// Printed line totals that are not quantity × unit price, numbered from 1.
// A printed total is rounded to the cent, so a 1-cent difference passes.
function lineTotalMismatches(lineItems: readonly Line[]): LineTotalMismatch[] {
  const mismatches: LineTotalMismatch[] = [];
  lineItems.forEach((line, i) => {
    const quantity = toDecimal(line.quantity);
    const unitPrice = toDecimal(line.unitPrice);
    const printed = toDecimal(line.total);
    if (quantity === null || unitPrice === null || printed === null) return;
    const computed = quantity.times(unitPrice);
    if (computed.minus(printed).abs().gt("0.01")) {
      const label = `${format(quantity, 0)} × ${format(unitPrice)}`;
      mismatches.push({ number: i + 1, label, computed, printed });
    }
  });
  return mismatches;
}

// Each printed line total must be quantity × unit price. Lines with a missing value are left
// out; with no line to compare (no printed totals), the check is left out.
export function checkLineTotals({ lineItems }: ExtractedInvoice): CheckResult | null {
  const checked = lineItems.filter(
    (l) => toDecimal(l.quantity) !== null && toDecimal(l.unitPrice) !== null && toDecimal(l.total) !== null,
  ).length;
  if (checked === 0) return null;

  const mismatches = lineTotalMismatches(lineItems);
  const scope = checked === lineItems.length ? `${checked} line(s)` : `${checked} of ${lineItems.length} lines`;
  if (mismatches.length === 0) {
    return {
      name: "line_totals",
      passed: true,
      expected: `quantity × unit price on ${scope}`,
      actual: `${scope} match`,
      message: "Each printed line total equals quantity × unit price.",
    };
  }
  return {
    name: "line_totals",
    passed: false,
    expected: mismatches.map((m) => `line ${m.number}: ${format(m.computed)}`).join(", "),
    actual: mismatches.map((m) => `line ${m.number}: ${format(m.printed)}`).join(", "),
    message: mismatches
      .map((m) => `Line ${m.number}: ${m.label} = ${format(m.computed)}, but the invoice prints ${format(m.printed)}.`)
      .join(" "),
  };
}

// Σ(quantity × unit price) must equal the total HT.
export function checkLineItemsSum({ totalHT, lineItems }: ExtractedInvoice): CheckResult | null {
  const ht = toDecimal(totalHT);
  if (ht === null || lineItems.length === 0) return null;

  let sum = new Decimal(0);
  for (const line of lineItems) {
    const quantity = toDecimal(line.quantity);
    const unitPrice = toDecimal(line.unitPrice);
    if (quantity === null || unitPrice === null) return null; // a partial sum would be misleading
    sum = sum.plus(quantity.times(unitPrice));
  }

  const difference = sum.minus(ht);
  const passed = difference.abs().lte(tolerance(lineItems.length));
  return {
    name: "line_items_sum",
    passed,
    expected: format(ht),
    actual: format(sum),
    message: passed
      ? "The line items add up to the total HT."
      : `The line items add up to ${format(sum)}, but the total HT is ${format(ht)} ` +
        `(difference: ${format(difference)}). ${sumHint(lineItems, ht)}`,
  };
}

// What may explain the difference. The sum above uses quantity × unit price, so a wrong printed
// line total does not explain it by itself: compare the printed line totals with HT to tell apart
// "a quantity or price is wrong" from "the HT is wrong too".
function sumHint(lineItems: readonly Line[], ht: Decimal): string {
  const mismatches = lineTotalMismatches(lineItems);
  if (mismatches.length === 0) return "A discount or shipping fee may explain it.";

  const lines = mismatches.map((m) => `line ${m.number}`).join(", ");
  const printed = lineItems.map((l) => toDecimal(l.total));
  if (printed.some((total) => total === null)) {
    return `The invoice also prints a wrong total on ${lines}: see the line totals check.`;
  }
  const printedSum = printed.reduce((sum: Decimal, total) => sum.plus(total!), new Decimal(0));
  if (printedSum.minus(ht).abs().lte(tolerance(lineItems.length))) {
    return (
      `The printed line totals do add up to the total HT, so the quantity or unit price on ${lines} ` +
      "may be wrong or misread: see the line totals check."
    );
  }
  return (
    `The printed line totals add up to ${format(printedSum)}, which does not match the total HT either. ` +
    `The invoice also prints a wrong total on ${lines}: see the line totals check.`
  );
}

// HT <= TTC. Credit notes (both negative) compare absolute values. Equal passes (VAT-exempt).
export function checkHtLteTtc({ totalHT, totalTTC }: ExtractedInvoice): CheckResult | null {
  const ht = toDecimal(totalHT);
  const ttc = toDecimal(totalTTC);
  if (ht === null || ttc === null) return null;

  const creditNote = ht.isNegative() && ttc.isNegative();
  const passed = creditNote ? ht.abs().lte(ttc.abs()) : ht.lte(ttc);
  return {
    name: "ht_lte_ttc",
    passed,
    expected: `HT <= ${format(ttc)}`,
    actual: `HT = ${format(ht)}`,
    message: passed
      ? "The total HT is not above the total TTC."
      : `The total HT (${format(ht)}) is above the total TTC (${format(ttc)}).`,
  };
}

// TTC must be HT × (1 + rate) for one of the rates in force on the invoice date, within the tolerance.
// Testing each rate (instead of rounding the implied rate) avoids false failures on small invoices.
export function checkVatRatePlausible({ totalHT, totalTTC, lineItems, date }: ExtractedInvoice): CheckResult | null {
  const ht = toDecimal(totalHT);
  const ttc = toDecimal(totalTTC);
  const rates = vatRatesOn(date.value);
  if (ht === null || ttc === null || ht.isZero() || rates === null) return null;

  const allowed = tolerance(lineItems.length);
  const matchingRate = rates.find((rate) => {
    const expectedTTC = ht.times(new Decimal(rate).dividedBy(100).plus(1));
    return ttc.minus(expectedTTC).abs().lte(allowed);
  });
  const impliedRate = ttc.minus(ht).dividedBy(ht).times(100);
  const when = date.value === null ? "today's rates, invoice date unknown" : `rates on ${date.value}`;

  return {
    name: "vat_rate_plausible",
    passed: matchingRate !== undefined,
    expected: `${ratesLabel(rates)} (${when})`,
    actual: `${impliedRate.toFixed(2)}%`,
    message:
      matchingRate !== undefined
        ? `The VAT rate matches ${matchingRate}% (${when}).`
        : vatFailureMessage(impliedRate, rates, when),
  };
}

// ---------- Helpers ----------

function vatFailureMessage(impliedRate: Decimal, rates: readonly number[], when: string): string {
  const rate = `${impliedRate.toFixed(2)}%`;
  if (impliedRate.isZero()) return "HT and TTC are equal: the invoice may be VAT-exempt.";
  if (impliedRate.gt(Math.min(...rates)) && impliedRate.lt(Math.max(...rates))) {
    return `The implied VAT rate is ${rate}, between the allowed rates (${when}): the invoice may mix several VAT rates.`;
  }
  return `The implied VAT rate is ${rate}, which is not ${ratesLabel(rates)} (${when}).`;
}

// "20%, 10% or 5.5%"
function ratesLabel(rates: readonly number[]): string {
  const labels = rates.map((rate) => `${rate}%`);
  return `${labels.slice(0, -1).join(", ")} or ${labels.at(-1)}`;
}

// Amount values are normalized decimal strings from parseAmount; anything else counts as null.
function toDecimal(field: AmountField): Decimal | null {
  if (field.value === null) return null;
  try {
    return new Decimal(field.value);
  } catch {
    return null;
  }
}

// At least 2 decimals, more if the amount has them (e.g. 3-decimal currencies).
// minDecimals 0 for quantities: "4", not "4.00".
function format(value: Decimal, minDecimals = 2): string {
  return value.toFixed(Math.max(minDecimals, value.decimalPlaces()));
}
