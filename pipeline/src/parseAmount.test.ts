import { describe, expect, it } from "vitest";
import { inferDecimalSeparator, parseAmount, type DecimalSeparator } from "./parseAmount";

describe("parseAmount", () => {
  it.each<[string, string, DecimalSeparator?]>([
    ["1 234,56 €", "1234.56"],
    ["1.234,56", "1234.56"],
    ["1,234.56", "1234.56"],
    ["€1,234.56", "1234.56"],
    ["1'234.56", "1234.56"],
    ["1234,5", "1234.5"],
    ["1.234.567", "1234567"],
    ["1 234", "1234"],
    ["0,00", "0.00"],
    ["0,500", "0.500"],
    ["(12,50)", "-12.50"],
    ["12,50-", "-12.50"],
    ["\u221212,50", "-12.50"],
    ["-12,50 €", "-12.50"],
    ["1\u00A0234,56", "1234.56"],
    ["1\u202F234,56 EUR", "1234.56"],
    ["1\u2009234,56", "1234.56"], // thin space
    ["\u00A0 1 234,56 €\u00A0", "1234.56"], // padding no-break spaces
    ["$1,234.56", "1234.56"],
    ["£ 99", "99"],
    ["12,50 DT", "12.50"],
    ["1'234'567,5", "1234567.5"],
    ["-0,00", "0.00"],
    ["USD 99.90", "99.90"],
    ["0,1234", "0.1234"],
    ["1,234", "1.234", ","],
    ["1.234", "1234", ","],
    ["1 234,567 TND", "1234.567", ","],
  ])("%s -> %s", (raw, expected, decimalSeparator) => {
    expect(parseAmount(raw, { decimalSeparator })).toEqual({ ok: true, value: expected });
  });

  it.each([
    "",
    "   ",
    "N/A",
    "20%",
    "12.34.56",
    "1,23,456.78",
    "1,234", // ambiguous without decimalSeparator
    "12,50 / 15,00",
    "12,50 15,00",
    "1.234,56,78",
    "12 €50",
  ])("rejects %j", (raw) => {
    const result = parseAmount(raw);
    expect(result.ok).toBe(false);
  });

  it("explains an ambiguous amount", () => {
    expect(parseAmount("1,234")).toEqual({ ok: false, reason: expect.stringMatching(/ambiguous/i) });
  });
});

describe("inferDecimalSeparator", () => {
  it("uses the separator proven by other amounts", () => {
    expect(inferDecimalSeparator(["1.234", "617,00", null])).toBe(",");
    expect(inferDecimalSeparator(["1,234", "1,234.50"])).toBe(".");
    expect(inferDecimalSeparator(["1.234.567"])).toBe(","); // repeated "." = thousands
  });

  it("returns undefined when nothing proves it or amounts disagree", () => {
    expect(inferDecimalSeparator(["1,234", "1 234", null])).toBeUndefined();
    expect(inferDecimalSeparator(["12,50", "12.50"])).toBeUndefined();
  });
});
