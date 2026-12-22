import { z } from "zod";

// ---------- Shared ----------

// A problem worth showing to the accountant.
// `field` names the field concerned ("totalHT", "lineItems[2].quantity"),
// or "document" for an issue with the whole invoice.
export const WarningSchema = z.object({
  field: z.string(),
  message: z.string(),
});

// ---------- What the LLM returns ----------
// Every value is text copied as printed, or null if not reliably readable.
// Our own code parses numbers and dates afterwards, never the LLM.

const rawText = z.string().nullable();

export const RawLineItemSchema = z.object({
  description: rawText,
  quantity: rawText,
  unitPrice: rawText,
});

export const RawInvoiceSchema = z.object({
  supplierName: rawText,
  date: rawText,
  invoiceNumber: rawText,
  totalHT: rawText,
  totalTTC: rawText,
  lineItems: z.array(RawLineItemSchema),
  warnings: z.array(WarningSchema),
});

// ---------- Clean invoice, after parsing ----------
// Same fields, still nullable: null means "not reliable, check by hand".

export const LineItemSchema = z.object({
  description: z.string().nullable(),
  quantity: z.number().nullable(),
  unitPrice: z.number().nullable(),
});

export const InvoiceSchema = z.object({
  supplierName: z.string().nullable(),
  date: z.iso.date().nullable(), // "YYYY-MM-DD"
  invoiceNumber: z.string().nullable(),
  totalHT: z.number().nullable(),
  totalTTC: z.number().nullable(),
  lineItems: z.array(LineItemSchema),
});

// ---------- Business checks ----------

export const CheckSchema = z.object({
  name: z.string(),
  status: z.enum(["passed", "failed", "skipped"]), // skipped = an input was null
  expected: z.number().nullable(),
  actual: z.number().nullable(),
  message: z.string(),
});

// ---------- Final result, one per PDF ----------

export const InvoiceResultSchema = z
  .object({
    file: z.string(),
    status: z.enum(["ok", "needs_review", "failed"]),
    data: InvoiceSchema.nullable(),
    warnings: z.array(WarningSchema),
    checks: z.array(CheckSchema),
    error: z.string().nullable(),
  })
  .refine((r) => (r.status === "failed") === (r.data === null), {
    message: "data must be null if and only if status is 'failed'",
  });

// ---------- Types ----------

export type Warning = z.infer<typeof WarningSchema>;
export type RawLineItem = z.infer<typeof RawLineItemSchema>;
export type RawInvoice = z.infer<typeof RawInvoiceSchema>;
export type LineItem = z.infer<typeof LineItemSchema>;
export type Invoice = z.infer<typeof InvoiceSchema>;
export type Check = z.infer<typeof CheckSchema>;
export type InvoiceResult = z.infer<typeof InvoiceResultSchema>;
