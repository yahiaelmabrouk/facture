import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FieldValue } from "./FieldValue";

afterEach(cleanup);

describe("FieldValue", () => {
  it("shows a present value", () => {
    render(<FieldValue field={{ value: "Hydrotech Composants", reason: null }} />);
    expect(screen.getByText("Hydrotech Composants")).toBeTruthy();
  });

  it("formats an amount, keeping every decimal and adding no currency symbol", () => {
    const { container } = render(
      <FieldValue field={{ raw: "1 234,567 TND", value: "1234.567", reason: null }} kind="amount" />,
    );
    expect(container.textContent).toMatch(/^1\s234,567$/);
  });

  it("shows a date without a timezone shift", () => {
    render(<FieldValue field={{ value: "2024-01-01", reason: null }} kind="date" />);
    expect(screen.getByText("01/01/2024")).toBeTruthy();
  });

  it("shows a Missing chip and the reason as visible text for null", () => {
    const { container } = render(<FieldValue field={{ value: null, reason: "Date illegible on the scan" }} kind="date" />);
    expect(screen.getByText("Missing")).toBeTruthy();
    expect(screen.getByText("Date illegible on the scan")).toBeTruthy();
    expect(container.textContent).not.toMatch(/N\/A|^-$|^0$/);
  });

  it("shows the raw text, a Not parsed chip and the reason for an unparsed amount", () => {
    render(<FieldValue field={{ raw: "1,234", value: null, reason: "Ambiguous separator" }} kind="amount" />);
    expect(screen.getByText("1,234")).toBeTruthy();
    expect(screen.getByText("Not parsed")).toBeTruthy();
    expect(screen.getByText("Ambiguous separator")).toBeTruthy();
    expect(screen.queryByText("Missing")).toBeNull();
  });
});
