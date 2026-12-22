import { RunOutputSchema } from "@shared/schema";
import { describe, expect, it } from "vitest";
import sample from "../../public/results.sample.json";
import { amount, check, failedResult, invoice, okResult, repairedWarning } from "../testing/fixtures";
import { badgeOf, sortResults } from "./status";

const missing = { value: null, reason: "Illegible" };

describe("badgeOf", () => {
  it("is Failed when the invoice failed", () => {
    expect(badgeOf(failedResult("a.pdf"))).toBe("failed");
  });

  it("is OK when every field is present and no check failed", () => {
    expect(badgeOf(okResult("a.pdf"))).toBe("ok");
  });

  it.each([
    ["a missing text field", invoice({ supplierName: missing })],
    ["a missing amount", invoice({ totalTTC: { raw: null, value: null, reason: "Illegible" } })],
    ["an amount read but not parsed", invoice({ totalHT: { raw: "1,234", value: null, reason: "Ambiguous" } })],
    [
      "a missing line field",
      invoice({ lineItems: [{ description: missing, quantity: amount("2"), unitPrice: amount("5"), total: amount("10") }] }),
    ],
    ["no line items", invoice({ lineItems: [] })],
  ])("is Needs review with %s", (_label, data) => {
    expect(badgeOf(okResult("a.pdf", data))).toBe("needs_review");
  });

  it("is OK when a line shows no printed total (many invoices don't)", () => {
    const line = { description: { value: "Vérin", reason: null }, quantity: amount("2"), unitPrice: amount("500.00") };
    const data = invoice({ lineItems: [{ ...line, total: { raw: null, value: null, reason: "No line total printed" } }] });
    expect(badgeOf(okResult("a.pdf", data))).toBe("ok");
  });

  it("is Needs review with a failed check, even when every field is present", () => {
    expect(badgeOf(okResult("a.pdf", invoice(), [check("line_items_sum", true), check("vat_rate_plausible", false)]))).toBe(
      "needs_review",
    );
  });
  it("is Needs review with a document warning, even when fields and checks are fine", () => {
    expect(badgeOf(okResult("a.pdf", invoice(), [check("line_items_sum", true)], [repairedWarning]))).toBe(
      "needs_review",
    );
  });
});

describe("sortResults", () => {
  it("orders Failed, Needs review, OK, then by file name", () => {
    const results = [
      okResult("b-ok.pdf"),
      okResult("c-review.pdf", invoice({ date: missing })),
      failedResult("z-failed.pdf"),
      okResult("a-ok.pdf"),
      failedResult("y-failed.pdf"),
    ];
    expect(sortResults(results).map((r) => r.file)).toEqual([
      "y-failed.pdf",
      "z-failed.pdf",
      "c-review.pdf",
      "a-ok.pdf",
      "b-ok.pdf",
    ]);
  });
});

describe("results.sample.json", () => {
  it("matches the pipeline schema and covers every badge", () => {
    const output = RunOutputSchema.parse(sample);
    expect(new Set(output.results.map(badgeOf))).toEqual(new Set(["failed", "needs_review", "ok"]));
  });
});
