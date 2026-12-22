import Decimal from "decimal.js";
import type { AmountField, CheckResult, ExtractedInvoice } from "./schema";

// Business checks on the extracted amounts. Pure functions: no I/O, never throw.
// Exact decimal arithmetic (decimal.js), never floats: 0.1 + 0.2 must be 0.3.
// A check with a null input is left out: null is never treated as 0.

// Allowed VAT rates, in percent.
export const VAT_RATES = [20, 10, 5.5] as const;

// Rounding allowance: printed amounts are rounded, so allow 1 cent per line, at least 2 cents.
export function tolerance(lineCount: number): Decimal {
  return Decimal.max("0.02", new Decimal("0.01").times(lineCount));
}

export function runChecks(invoice: ExtractedInvoice): CheckResult[] {
  const checks = [checkLineItemsSum(invoice), checkHtLteTtc(invoice), checkVatRatePlausible(invoice)];
  return checks.filter((check): check is CheckResult => check !== null);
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
        `(difference: ${format(difference)}). A discount or shipping fee may explain it.`,
  };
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

// TTC must be HT × (1 + rate) for one of the allowed rates, within the tolerance.
// Testing each rate (instead of rounding the implied rate) avoids false failures on small invoices.
export function checkVatRatePlausible({ totalHT, totalTTC, lineItems }: ExtractedInvoice): CheckResult | null {
  const ht = toDecimal(totalHT);
  const ttc = toDecimal(totalTTC);
  if (ht === null || ttc === null || ht.isZero()) return null;

  const allowed = tolerance(lineItems.length);
  const matchingRate = VAT_RATES.find((rate) => {
    const expectedTTC = ht.times(new Decimal(rate).dividedBy(100).plus(1));
    return ttc.minus(expectedTTC).abs().lte(allowed);
  });
  const impliedRate = ttc.minus(ht).dividedBy(ht).times(100);

  return {
    name: "vat_rate_plausible",
    passed: matchingRate !== undefined,
    expected: ratesLabel(),
    actual: `${impliedRate.toFixed(2)}%`,
    message: matchingRate !== undefined ? `The VAT rate matches ${matchingRate}%.` : vatFailureMessage(impliedRate),
  };
}

// ---------- Helpers ----------

function vatFailureMessage(impliedRate: Decimal): string {
  const rate = `${impliedRate.toFixed(2)}%`;
  if (impliedRate.isZero()) return "HT and TTC are equal: the invoice may be VAT-exempt.";
  if (impliedRate.gt(Math.min(...VAT_RATES)) && impliedRate.lt(Math.max(...VAT_RATES))) {
    return `The implied VAT rate is ${rate}, between the standard rates: the invoice may mix several VAT rates.`;
  }
  return `The implied VAT rate is ${rate}, which is not ${ratesLabel()}.`;
}

// "20%, 10% or 5.5%"
function ratesLabel(): string {
  const labels = VAT_RATES.map((rate) => `${rate}%`);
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
function format(value: Decimal): string {
  return value.toFixed(Math.max(2, value.decimalPlaces()));
}
