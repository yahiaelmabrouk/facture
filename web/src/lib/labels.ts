import type { CheckName, FailureReason, FailureStage } from "@shared/schema";

// Plain-language labels for an accountant. Keyed by the pipeline's enums, so a new
// check or failure reason fails the type-check until it gets a label here.

export const FIELD_LABELS = {
  supplierName: "Supplier",
  invoiceNumber: "Invoice number",
  date: "Date",
  totalHT: "Total excl. tax (HT)",
  totalTTC: "Total incl. tax (TTC)",
} as const;

export const LINE_LABELS = {
  description: "Description",
  quantity: "Quantity",
  unitPrice: "Unit price",
} as const;

export const CHECK_LABELS: Record<CheckName, string> = {
  line_items_sum: "Line items add up to the total HT",
  ht_lte_ttc: "Total HT is not above total TTC",
  vat_rate_plausible: "VAT rate is a standard rate",
};

export const STAGE_LABELS: Record<FailureStage, string> = {
  ocr: "Reading the PDF",
  extract: "Extracting the data",
  checks: "Running the checks",
  not_started: "Not started",
};

export const REASON_LABELS: Record<FailureReason, string> = {
  unreadable: "The file is not a readable PDF.",
  protected: "The PDF is password-protected.",
  empty: "The document contains no text.",
  too_large: "The file is too large to process.",
  api_error: "The reading service returned an error.",
  validation: "The extracted data was still invalid after a retry.",
  auth: "The API key was refused, so the run stopped.",
  unexpected: "An unexpected error occurred.",
};
