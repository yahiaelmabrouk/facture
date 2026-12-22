import { describe, expect, it } from "vitest";
import { InvoiceResultSchema, InvoiceSchema, RawInvoiceSchema, type Invoice } from "./schema";

const validInvoice: Invoice = {
  supplierName: "Méca Précision",
  date: "2024-03-15",
  invoiceNumber: "F-2024-001",
  totalHT: 100,
  totalTTC: 120,
  lineItems: [{ description: "Joint hydraulique", quantity: 2, unitPrice: 50 }],
};

describe("RawInvoiceSchema", () => {
  it("accepts values copied as printed", () => {
    const raw = {
      supplierName: "Méca Précision",
      date: "15/03/2024",
      invoiceNumber: "F-2024-001",
      totalHT: "1 234,56 €",
      totalTTC: null,
      lineItems: [{ description: "Joint", quantity: "2", unitPrice: "50,00" }],
      warnings: [{ field: "totalTTC", message: "Illegible on the scan" }],
    };
    expect(RawInvoiceSchema.safeParse(raw).success).toBe(true);
  });

  it("rejects a number where text is expected", () => {
    const raw = {
      supplierName: null,
      date: null,
      invoiceNumber: null,
      totalHT: 1234.56,
      totalTTC: null,
      lineItems: [],
      warnings: [],
    };
    expect(RawInvoiceSchema.safeParse(raw).success).toBe(false);
  });
});

describe("InvoiceSchema", () => {
  it("accepts a valid invoice", () => {
    expect(InvoiceSchema.safeParse(validInvoice).success).toBe(true);
  });

  it("accepts null fields", () => {
    const invoice = {
      ...validInvoice,
      date: null,
      totalHT: null,
      lineItems: [{ description: null, quantity: null, unitPrice: null }],
    };
    expect(InvoiceSchema.safeParse(invoice).success).toBe(true);
  });

  it("rejects a missing field (null must be explicit)", () => {
    const { totalTTC: _omitted, ...invoice } = validInvoice;
    expect(InvoiceSchema.safeParse(invoice).success).toBe(false);
  });

  it("rejects an amount given as text", () => {
    expect(InvoiceSchema.safeParse({ ...validInvoice, totalHT: "100" }).success).toBe(false);
  });

  it("rejects a non-ISO date", () => {
    expect(InvoiceSchema.safeParse({ ...validInvoice, date: "15/03/2024" }).success).toBe(false);
  });
});

describe("InvoiceResultSchema", () => {
  const base = { file: "facture_1.pdf", warnings: [], checks: [], error: null };

  it("accepts an ok result with data", () => {
    const result = { ...base, status: "ok", data: validInvoice };
    expect(InvoiceResultSchema.safeParse(result).success).toBe(true);
  });

  it("accepts a failed result with null data", () => {
    const result = { ...base, status: "failed", data: null, error: "Unreadable PDF" };
    expect(InvoiceResultSchema.safeParse(result).success).toBe(true);
  });

  it("rejects a failed result that still has data", () => {
    const result = { ...base, status: "failed", data: validInvoice };
    expect(InvoiceResultSchema.safeParse(result).success).toBe(false);
  });

  it("rejects an unknown status", () => {
    const result = { ...base, status: "maybe", data: validInvoice };
    expect(InvoiceResultSchema.safeParse(result).success).toBe(false);
  });
});
