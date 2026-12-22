import { describe, expect, it } from "vitest";
import { checkHtLteTtc, checkLineItemsSum, checkVatRatePlausible, runChecks, tolerance } from "./checks";
import { amount, extractedInvoice, line, missingAmount } from "./testing/fixtures";

const invoice = extractedInvoice(); // 1250 HT, 1500 TTC, lines add up

describe("tolerance", () => {
  it("is 1 cent per line, at least 2 cents", () => {
    expect(tolerance(0).toString()).toBe("0.02");
    expect(tolerance(2).toString()).toBe("0.02");
    expect(tolerance(5).toString()).toBe("0.05");
  });
});

describe("runChecks", () => {
  it("runs the three checks when all inputs are present", () => {
    expect(runChecks(invoice).map((c) => [c.name, c.passed])).toEqual([
      ["line_items_sum", true],
      ["ht_lte_ttc", true],
      ["vat_rate_plausible", true],
    ]);
  });

  it("leaves out every check whose input is null (null is never 0)", () => {
    expect(runChecks(extractedInvoice({ totalHT: missingAmount("Illegible") }))).toEqual([]);
    expect(runChecks(extractedInvoice({ totalTTC: missingAmount("Illegible") })).map((c) => c.name)).toEqual([
      "line_items_sum",
    ]);
  });
});

describe("checkLineItemsSum", () => {
  it("passes when the lines add up to HT", () => {
    expect(checkLineItemsSum(invoice)).toMatchObject({ passed: true, expected: "1250.00", actual: "1250.00" });
  });

  it("fails with the difference and a hint about discounts or shipping", () => {
    const check = checkLineItemsSum(extractedInvoice({ totalHT: amount("1300.00") }));
    expect(check).toMatchObject({ passed: false, expected: "1300.00", actual: "1250.00" });
    expect(check?.message).toContain("difference: -50.00");
    expect(check?.message).toMatch(/discount or shipping/);
  });

  it("uses exact decimals: 0.1 + 0.2 = 0.3", () => {
    const lines = [line(amount("1"), amount("0.1")), line(amount("1"), amount("0.2"))];
    const check = checkLineItemsSum(extractedInvoice({ totalHT: amount("0.3"), lineItems: lines }));
    expect(check).toMatchObject({ passed: true, actual: "0.30" });
  });

  it("passes at exactly the tolerance and fails just over it", () => {
    const oneLine = [line(amount("1"), amount("100.00"))]; // tolerance 0.02
    expect(checkLineItemsSum(extractedInvoice({ totalHT: amount("100.02"), lineItems: oneLine }))?.passed).toBe(true);
    expect(checkLineItemsSum(extractedInvoice({ totalHT: amount("100.021"), lineItems: oneLine }))?.passed).toBe(false);
  });

  it("is skipped with no lines, or when one line has a null quantity", () => {
    expect(checkLineItemsSum(extractedInvoice({ lineItems: [] }))).toBeNull();
    const lines = [line(amount("10"), amount("25.00")), line(missingAmount("Smudged"), amount("500.00"))];
    expect(checkLineItemsSum(extractedInvoice({ lineItems: lines }))).toBeNull();
  });

  it("is skipped when a unit price or HT is null", () => {
    expect(checkLineItemsSum(extractedInvoice({ lineItems: [line(amount("1"), missingAmount("?"))] }))).toBeNull();
    expect(checkLineItemsSum(extractedInvoice({ totalHT: missingAmount("?") }))).toBeNull();
  });
});

describe("checkHtLteTtc", () => {
  it("passes when HT < TTC, and when HT = TTC (VAT-exempt)", () => {
    expect(checkHtLteTtc(invoice)?.passed).toBe(true);
    expect(checkHtLteTtc(extractedInvoice({ totalTTC: amount("1250.00") }))?.passed).toBe(true);
  });

  it("fails when HT > TTC", () => {
    expect(checkHtLteTtc(extractedInvoice({ totalHT: amount("1600.00") }))).toMatchObject({
      passed: false,
      expected: "HT <= 1500.00",
      actual: "HT = 1600.00",
    });
  });

  it("compares absolute values for a credit note", () => {
    const creditNote = { totalHT: amount("-100.00"), totalTTC: amount("-120.00") };
    expect(checkHtLteTtc(extractedInvoice(creditNote))?.passed).toBe(true);
    expect(checkHtLteTtc(extractedInvoice({ ...creditNote, totalHT: amount("-130.00") }))?.passed).toBe(false);
  });

  it("is skipped when HT or TTC is null", () => {
    expect(checkHtLteTtc(extractedInvoice({ totalHT: missingAmount("?") }))).toBeNull();
    expect(checkHtLteTtc(extractedInvoice({ totalTTC: missingAmount("?") }))).toBeNull();
  });
});

describe("checkVatRatePlausible", () => {
  const vat = (ht: string, ttc: string) =>
    checkVatRatePlausible(extractedInvoice({ totalHT: amount(ht), totalTTC: amount(ttc), lineItems: [] }));

  it.each([
    ["1000.00", "1200.00", "20%"],
    ["1000.00", "1100.00", "10%"],
    ["1000.00", "1055.00", "5.5%"],
    ["1234.56", "1481.47", "20%"], // VAT rounded to the cent
    ["0.10", "0.12", "20%"], // tiny invoice: rounding must not fail it
  ])("passes for HT %s / TTC %s (%s)", (ht, ttc, rate) => {
    expect(vat(ht, ttc)).toMatchObject({ passed: true, expected: "20%, 10% or 5.5%", message: expect.stringContaining(rate) });
  });

  it("suggests mixed VAT rates when the implied rate is between 5.5% and 20%", () => {
    const check = vat("1000.00", "1150.00");
    expect(check).toMatchObject({ passed: false, actual: "15.00%" });
    expect(check?.message).toMatch(/mix several VAT rates/);
  });

  it("suggests a VAT-exempt invoice when HT = TTC", () => {
    const check = vat("1000.00", "1000.00");
    expect(check).toMatchObject({ passed: false, actual: "0.00%" });
    expect(check?.message).toMatch(/VAT-exempt/);
  });

  it("fails a rate above 20%", () => {
    expect(vat("1000.00", "1250.00")).toMatchObject({ passed: false, actual: "25.00%" });
  });

  it("works on a credit note", () => {
    expect(vat("-100.00", "-120.00")?.passed).toBe(true);
  });

  it("is skipped when HT is 0 or an input is null", () => {
    expect(vat("0", "0")).toBeNull();
    expect(checkVatRatePlausible(extractedInvoice({ totalTTC: missingAmount("?") }))).toBeNull();
    expect(checkVatRatePlausible(extractedInvoice({ totalHT: missingAmount("?") }))).toBeNull();
  });
});
