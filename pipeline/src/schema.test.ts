import { describe, expect, it } from "vitest";
import { FileResultSchema, RawInvoiceSchema } from "./schema";
import { extractedInvoice } from "./testing/fixtures";

describe("RawInvoiceSchema", () => {
  const ok = (value: string) => ({ value, reason: null });
  const missing = (reason: string) => ({ value: null, reason });
  const raw = {
    supplierName: ok("Méca Précision"),
    invoiceNumber: ok("F-2024-001"),
    date: ok("2024-03-15"),
    totalHT: ok("1 234,56 €"),
    totalTTC: missing("Illegible on the scan"),
    lineItems: [{ description: ok("Joint"), quantity: ok("2"), unitPrice: ok("50,00"), total: missing("No line total") }],
  };

  it("accepts values copied as printed, and null with a reason", () => {
    expect(RawInvoiceSchema.safeParse(raw).success).toBe(true);
  });

  it("rejects null without a reason", () => {
    const result = RawInvoiceSchema.safeParse({ ...raw, totalTTC: { value: null, reason: null } });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["totalTTC", "reason"]);
  });

  it("rejects a value that also has a reason", () => {
    expect(RawInvoiceSchema.safeParse({ ...raw, totalHT: { value: "100", reason: "unsure" } }).success).toBe(false);
  });

  it("accepts the date as printed (our code parses it), but not an empty one", () => {
    expect(RawInvoiceSchema.safeParse({ ...raw, date: ok("03/06/26") }).success).toBe(true);
    expect(RawInvoiceSchema.safeParse({ ...raw, date: ok("") }).success).toBe(false);
  });

  it("rejects a number where text is expected", () => {
    expect(RawInvoiceSchema.safeParse({ ...raw, totalHT: { value: 1234.56, reason: null } }).success).toBe(false);
  });

  it("rejects a missing key (null must be explicit)", () => {
    const { totalTTC: _omitted, ...withoutTTC } = raw;
    expect(RawInvoiceSchema.safeParse(withoutTTC).success).toBe(false);
    expect(RawInvoiceSchema.safeParse({ ...raw, totalHT: { value: "100" } }).success).toBe(false);
  });
});

describe("FileResultSchema", () => {
  const base = { file: "facture_1.pdf", checks: [], durationMs: 1200 };
  const error = { stage: "ocr", reason: "protected", message: "The PDF is password-protected." };
  const provenance = {
    pageCount: 1,
    textLayer: "garbled",
    ocrModel: "mistral-ocr-latest",
    extractModel: "mistral-medium-latest",
    extractAttempts: 1,
  };
  const warnings = [{ code: "encoding_repaired", message: "Broken characters were repaired." }];
  const ok = { ...base, status: "ok", data: extractedInvoice(), warnings, provenance };

  it("accepts an ok result with data, and a failed result with an error", () => {
    expect(FileResultSchema.safeParse(ok).success).toBe(true);
    expect(FileResultSchema.safeParse({ ...base, status: "failed", error }).success).toBe(true);
  });

  it("loads a result written before line totals were extracted, with the total marked missing", () => {
    const data = extractedInvoice();
    const oldLines = data.lineItems.map(({ total: _omitted, ...rest }) => rest);
    const parsed = FileResultSchema.parse({ ...ok, data: { ...data, lineItems: oldLines } });
    if (parsed.status !== "ok") throw new Error("expected ok");
    expect(parsed.data.lineItems[0]?.total).toEqual({
      raw: null,
      value: null,
      reason: "Line total not extracted in this run.",
    });
  });

  it("requires provenance on an ok result, and rejects an unknown text layer or warning", () => {
    const { provenance: _omitted, ...withoutProvenance } = ok;
    expect(FileResultSchema.safeParse(withoutProvenance).success).toBe(false);
    expect(FileResultSchema.safeParse({ ...ok, provenance: { ...provenance, textLayer: "weird" } }).success).toBe(false);
    expect(FileResultSchema.safeParse({ ...ok, warnings: [{ code: "oops", message: "?" }] }).success).toBe(false);
  });

  it("rejects an ok result without data, or a failed one without an error", () => {
    expect(FileResultSchema.safeParse({ ...base, status: "ok" }).success).toBe(false);
    expect(FileResultSchema.safeParse({ ...base, status: "failed" }).success).toBe(false);
  });

  it("rejects an unknown status or failure reason", () => {
    expect(FileResultSchema.safeParse({ ...base, status: "maybe", error }).success).toBe(false);
    expect(FileResultSchema.safeParse({ ...base, status: "failed", error: { ...error, reason: "oops" } }).success).toBe(
      false,
    );
  });
});
