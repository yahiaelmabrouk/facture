import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { check, invoice, okResult, provenance, repairedWarning } from "../testing/fixtures";
import { InvoiceDetail } from "./InvoiceDetail";

afterEach(cleanup);

describe("InvoiceDetail", () => {
  it("lists a document warning in the review banner", () => {
    render(<InvoiceDetail result={okResult("a.pdf", invoice(), [check("line_items_sum", true)], [repairedWarning])} currency={null} />);
    const banner = screen.getByRole("region", { name: "Needs review" });
    expect(within(banner).getByText(/1 document warning/)).toBeTruthy();
    expect(within(banner).getByText("Broken characters repaired")).toBeTruthy();
  });

  it("shows no banner when there is nothing to check", () => {
    render(<InvoiceDetail result={okResult("a.pdf")} currency={null} />);
    expect(screen.queryByRole("region", { name: "Needs review" })).toBeNull();
  });

  it("says how the document was read", () => {
    const scanned = { ...okResult("scan.pdf"), provenance: provenance({ pageCount: 2, textLayer: "none" }) };
    render(<InvoiceDetail result={scanned} currency={null} />);
    expect(screen.getByText(/2 pages · scanned document, read from the page images · read by mistral-ocr-latest/)).toBeTruthy();
  });
});
