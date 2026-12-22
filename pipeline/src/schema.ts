import { z } from "zod";

// Browser-safe: imports only zod (no Node APIs, Mistral client or env), because the
// review UI in web/ imports these schemas and types directly.

// ---------- What the LLM returns ----------
// This schema is the source of truth: the JSON schema sent to Mistral is derived from it.
// Every field is { value, reason }: a value copied as printed, or null plus the reason why.
// Our own code parses amounts and dates afterwards, never the LLM.

function field(value: z.ZodType<string>, description: string) {
  return z
    .object({ value: value.nullable(), reason: z.string().nullable() })
    .refine((f) => f.value === null || f.reason === null, {
      message: "value is set, so reason must be null",
      path: ["reason"],
    })
    .refine((f) => f.value !== null || (f.reason ?? "").trim() !== "", {
      message: "value is null, so reason must explain why",
      path: ["reason"],
    })
    .describe(description);
}

const text = z.string().min(1);

export const RawLineItemSchema = z.object({
  description: field(text, "Product or service description"),
  quantity: field(text, "Quantity as printed, without the unit"),
  unitPrice: field(text, "Unit price, copied exactly as printed"),
  total: field(text, "Line total, copied exactly as printed (null if the line shows no total)"),
});

export const RawInvoiceSchema = z.object({
  supplierName: field(text, "Name of the company that issued the invoice"),
  invoiceNumber: field(text, "Invoice number"),
  date: field(text, "Invoice issue date (not the due date), copied exactly as printed"),
  totalHT: field(text, "Total before tax (HT), copied exactly as printed"),
  totalTTC: field(text, "Total including tax (TTC), copied exactly as printed"),
  lineItems: z.array(RawLineItemSchema),
});

// ---------- After extraction: amounts and the date parsed by our code ----------
// The date value is YYYY-MM-DD, or null with a reason quoting what was printed.
// `raw` keeps what was printed; `value` is a normalized decimal string ("1234.56"), or null
// with a reason (unreadable, or a format we refuse to guess, e.g. "1,234").

const TextFieldSchema = z.object({ value: z.string().nullable(), reason: z.string().nullable() });

const AmountFieldSchema = z.object({
  raw: z.string().nullable(),
  value: z.string().nullable(),
  reason: z.string().nullable(),
});

export const ExtractedInvoiceSchema = z.object({
  supplierName: TextFieldSchema,
  invoiceNumber: TextFieldSchema,
  date: TextFieldSchema,
  totalHT: AmountFieldSchema,
  totalTTC: AmountFieldSchema,
  lineItems: z.array(
    z.object({
      description: TextFieldSchema,
      quantity: AmountFieldSchema,
      unitPrice: AmountFieldSchema,
      // Printed line total. Results written before it was extracted still load, as missing.
      total: AmountFieldSchema.default({ raw: null, value: null, reason: "Line total not extracted in this run." }),
    }),
  ),
});

// ---------- Business checks ----------
// A check whose inputs are null is left out. A failed check is a warning for human
// review: it never changes the invoice status or the extracted values.
// Every check checks.ts can run: the UI lists the ones absent from a result as skipped.

export const CheckNameSchema = z.enum(["line_totals", "line_items_sum", "ht_lte_ttc", "vat_rate_plausible"]);

export const CheckResultSchema = z.object({
  name: CheckNameSchema,
  passed: z.boolean(),
  expected: z.string(),
  actual: z.string(),
  message: z.string(),
});

// ---------- Provenance and document warnings ----------

// The PDF's own text layer, checked locally. We never extract from it (Mistral OCR reads the
// document), but a garbled layer is the sign of an encoding problem worth knowing about.
export const TextLayerSchema = z.enum([
  "none", // no text in the PDF: a scan, read from the page images
  "ok",
  "garbled", // broken characters (mojibake, e.g. "Ã©" for "é")
  "unknown", // the local check could not open the PDF
]);

// Where the data comes from, for traceability. The file name is on the result itself.
export const ProvenanceSchema = z.object({
  pageCount: z.number().int().nonnegative(),
  textLayer: TextLayerSchema,
  ocrModel: z.string(),
  extractModel: z.string(),
  extractAttempts: z.number().int().positive(), // 2 = the first LLM output was invalid
});

// Something about the whole document that a person should check. Like a failed check,
// it never changes the extracted values.
export const DocumentWarningCodeSchema = z.enum([
  "encoding_repaired", // broken characters in the OCR text were repaired before extraction
  "encoding_damaged", // some broken characters could not be repaired
]);

export const DocumentWarningSchema = z.object({ code: DocumentWarningCodeSchema, message: z.string() });

// ---------- Final result, one per PDF ----------

export const FailureStageSchema = z.enum(["ocr", "extract", "checks", "not_started"]);

export const FailureReasonSchema = z.enum([
  "unreadable",
  "protected",
  "empty",
  "too_large",
  "api_error",
  "validation",
  "auth", // API key refused: the run stopped
  "unexpected", // a bug or an error we didn't plan for
]);

export const FileResultSchema = z.discriminatedUnion("status", [
  z.object({
    file: z.string(),
    status: z.literal("ok"),
    data: ExtractedInvoiceSchema, // keeps raw amounts and null reasons
    checks: z.array(CheckResultSchema),
    warnings: z.array(DocumentWarningSchema),
    provenance: ProvenanceSchema,
    durationMs: z.number(),
  }),
  z.object({
    file: z.string(),
    status: z.literal("failed"),
    error: z.object({ stage: FailureStageSchema, reason: FailureReasonSchema, message: z.string() }),
    checks: z.array(CheckResultSchema),
    durationMs: z.number(),
  }),
]);

// ---------- The file written for the UI (out/results.json) ----------

export const RunOutputSchema = z.object({
  generatedAt: z.iso.datetime(),
  summary: z.object({
    total: z.number(),
    ok: z.number(),
    failed: z.number(),
    withFailedChecks: z.number(),
  }),
  results: z.array(FileResultSchema),
});

// ---------- Types ----------

export type RawLineItem = z.infer<typeof RawLineItemSchema>;
export type RawInvoice = z.infer<typeof RawInvoiceSchema>;
export type RawField = RawInvoice["supplierName"];
export type TextField = z.infer<typeof TextFieldSchema>;
export type AmountField = z.infer<typeof AmountFieldSchema>;
export type ExtractedInvoice = z.infer<typeof ExtractedInvoiceSchema>;
export type CheckName = z.infer<typeof CheckNameSchema>;
export type CheckResult = z.infer<typeof CheckResultSchema>;
export type TextLayer = z.infer<typeof TextLayerSchema>;
export type Provenance = z.infer<typeof ProvenanceSchema>;
export type DocumentWarning = z.infer<typeof DocumentWarningSchema>;
export type DocumentWarningCode = z.infer<typeof DocumentWarningCodeSchema>;
export type FailureStage = z.infer<typeof FailureStageSchema>;
export type FailureReason = z.infer<typeof FailureReasonSchema>;
export type FileResult = z.infer<typeof FileResultSchema>;
export type RunOutput = z.infer<typeof RunOutputSchema>;
