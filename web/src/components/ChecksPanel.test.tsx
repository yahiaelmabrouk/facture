import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { check } from "../testing/fixtures";
import { ChecksPanel } from "./ChecksPanel";

afterEach(cleanup);

// One list item per check the pipeline can run, in a fixed order.
const items = () => {
  const [lineTotals, sum, htTtc, vat] = screen.getAllByRole("listitem");
  if (!lineTotals || !sum || !htTtc || !vat) throw new Error("expected 4 checks");
  return { lineTotals, sum, htTtc, vat };
};

describe("ChecksPanel", () => {
  it("shows a passed check with text, not only an icon", () => {
    render(<ChecksPanel checks={[check("line_items_sum", true)]} />);
    const { sum } = items();
    expect(within(sum).getByText("Passed")).toBeTruthy();
    expect(within(sum).getByText("Line items add up to the total HT")).toBeTruthy();
  });

  it("shows a failed check with its message, expected and actual", () => {
    render(<ChecksPanel checks={[check("line_items_sum", false)]} />);
    const { sum } = items();
    expect(within(sum).getByText("Failed")).toBeTruthy();
    expect(within(sum).getByText(/discount or shipping fee/)).toBeTruthy();
    expect(within(sum).getByText("1000.00")).toBeTruthy();
    expect(within(sum).getByText("950.00")).toBeTruthy();
  });

  it("lists checks absent from the array as not run, never as passed", () => {
    render(<ChecksPanel checks={[check("line_items_sum", true)]} />);
    const { lineTotals, htTtc, vat } = items();
    for (const item of [lineTotals, htTtc, vat]) {
      expect(within(item).getByText("Not run: missing data.")).toBeTruthy();
      expect(within(item).queryByText("Passed")).toBeNull();
      expect(item.className).toContain("check-skipped");
    }
  });

  it("says so when no check could run", () => {
    render(<ChecksPanel checks={[]} />);
    expect(screen.getByText(/No check could run/)).toBeTruthy();
    expect(screen.getAllByText("Not run: missing data.")).toHaveLength(4);
  });
});
