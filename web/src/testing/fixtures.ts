import type {
  AmountField,
  CheckResult,
  DocumentWarning,
  ExtractedInvoice,
  FileResult,
  Provenance,
  TextField,
} from "@shared/schema";

// Small builders for tests only.

export const text = (value: string): TextField => ({ value, reason: null });
export const amount = (value: string): AmountField => ({ raw: value, value, reason: null });

export const invoice = (overrides: Partial<ExtractedInvoice> = {}): ExtractedInvoice => ({
  supplierName: text("Hydrotech Composants"),
  invoiceNumber: text("HC-1"),
  date: text("2024-03-15"),
  totalHT: amount("1000.00"),
  totalTTC: amount("1200.00"),
  lineItems: [{ description: text("Vérin"), quantity: amount("2"), unitPrice: amount("500.00"), total: amount("1000.00") }],
  ...overrides,
});

export const check = (name: CheckResult["name"], passed: boolean): CheckResult => ({
  name,
  passed,
  expected: "1000.00",
  actual: passed ? "1000.00" : "950.00",
  message: passed ? `${name} passed.` : `${name} failed: a discount or shipping fee may explain it.`,
});

export const provenance = (overrides: Partial<Provenance> = {}): Provenance => ({
  pageCount: 1,
  textLayer: "ok",
  ocrModel: "mistral-ocr-latest",
  extractModel: "mistral-medium-latest",
  extractAttempts: 1,
  ...overrides,
});

export const repairedWarning: DocumentWarning = {
  code: "encoding_repaired",
  message: "The document text had 3 broken character(s), repaired automatically before extraction.",
};

export const okResult = (
  file: string,
  data = invoice(),
  checks = [check("line_items_sum", true)],
  warnings: DocumentWarning[] = [],
): FileResult => ({
  file,
  status: "ok",
  data,
  checks,
  warnings,
  provenance: provenance(),
  durationMs: 1000,
});

export const failedResult = (file: string): FileResult => ({
  file,
  status: "failed",
  error: { stage: "ocr", reason: "protected", message: "The PDF is password-protected." },
  checks: [],
  durationMs: 20,
});
