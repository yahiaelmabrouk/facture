import type { CheckName, DocumentWarningCode, FailureReason, FailureStage, TextLayer } from "@shared/schema";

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
  total: "Line total",
} as const;

export const CHECK_LABELS: Record<CheckName, string> = {
  line_totals: "Each line total equals quantity × unit price",
  line_items_sum: "Line items add up to the total HT",
  ht_lte_ttc: "Total HT is not above total TTC",
  vat_rate_plausible: "VAT rate is valid for the invoice date",
};

export const WARNING_LABELS: Record<DocumentWarningCode, string> = {
  encoding_repaired: "Broken characters repaired",
  encoding_damaged: "Broken characters not repaired",
};

// How the document was read, for the source line. null: nothing worth saying.
export const TEXT_LAYER_LABELS: Record<TextLayer, string | null> = {
  none: "scanned document, read from the page images",
  ok: null,
  garbled: "the PDF's hidden text is corrupted, read from the page images",
  unknown: null,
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
