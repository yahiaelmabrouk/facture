import type { AmountField, ExtractedInvoice, TextField } from "../schema";

// Small builders for tests only.

export const text = (value: string): TextField => ({ value, reason: null });
export const missingText = (reason: string): TextField => ({ value: null, reason });

// A parsed amount: `value` is the normalized decimal string; raw mimics the printed form.
export const amount = (value: string): AmountField => ({ raw: `${value.replace(".", ",")} €`, value, reason: null });
export const missingAmount = (reason: string): AmountField => ({ raw: null, value: null, reason });

export const line = (
  quantity: AmountField,
  unitPrice: AmountField,
  description = "Item",
  total: AmountField = missingAmount("No line total printed"),
) => ({
  description: text(description),
  quantity,
  unitPrice,
  total,
});

// A consistent invoice: 10 × 25 = 250 and 2 × 500 = 1000 (printed line totals), 1250 HT, 20% VAT = 1500 TTC.
export function extractedInvoice(overrides: Partial<ExtractedInvoice> = {}): ExtractedInvoice {
  return {
    supplierName: text("Méca Précision"),
    invoiceNumber: text("F-2024-001"),
    date: text("2024-03-15"),
    totalHT: amount("1250.00"),
    totalTTC: amount("1500.00"),
    lineItems: [
      line(amount("10"), amount("25.00"), "Joint", amount("250.00")),
      line(amount("2"), amount("500.00"), "Vérin", amount("1000.00")),
    ],
    ...overrides,
  };
}
