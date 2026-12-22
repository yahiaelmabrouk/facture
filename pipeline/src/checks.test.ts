import { describe, expect, it } from "vitest";
import {
  checkHtLteTtc,
  checkLineItemsSum,
  checkLineTotals,
  checkVatRatePlausible,
  runChecks,
  tolerance,
} from "./checks";
import { amount, extractedInvoice, line, missingAmount, missingText, text } from "./testing/fixtures";

const invoice = extractedInvoice(); // 1250 HT, 1500 TTC, lines add up

describe("tolerance", () => {
  it("is 1 cent per line, at least 2 cents", () => {
    expect(tolerance(0).toString()).toBe("0.02");
    expect(tolerance(2).toString()).toBe("0.02");
    expect(tolerance(5).toString()).toBe("0.05");
  });
});

describe("runChecks", () => {
  it("runs the four checks when all inputs are present", () => {
    expect(runChecks(invoice).map((c) => [c.name, c.passed])).toEqual([
      ["line_totals", true],
      ["line_items_sum", true],
      ["ht_lte_ttc", true],
      ["vat_rate_plausible", true],
    ]);
  });

  it("leaves out every check whose input is null (null is never 0)", () => {
    expect(runChecks(extractedInvoice({ totalHT: missingAmount("Illegible") })).map((c) => c.name)).toEqual([
      "line_totals",
    ]);
    expect(runChecks(extractedInvoice({ totalTTC: missingAmount("Illegible") })).map((c) => c.name)).toEqual([
      "line_totals",
      "line_items_sum",
    ]);
  });
});

// facture_2: "Taille de haies" 4 × 95€ printed as 285€ (should be 380€), HT printed as 1 040€.
const botanica = extractedInvoice({
  totalHT: amount("1040"),
  totalTTC: amount("1248"),
  lineItems: [
    line(amount("1"), amount("320"), "Tonte", amount("320")),
    line(amount("4"), amount("95"), "Taille de haies", amount("285")),
    line(amount("1"), amount("140"), "Plantation", amount("140")),
    line(amount("3"), amount("60"), "Traitement", amount("180")),
  ],
});

describe("checkLineTotals", () => {
  it("passes when every printed line total is quantity × unit price", () => {
    expect(checkLineTotals(invoice)).toMatchObject({
      passed: true,
      expected: "quantity × unit price on 2 line(s)",
      actual: "2 line(s) match",
    });
  });

  it("names the line whose printed total is wrong", () => {
    expect(checkLineTotals(botanica)).toEqual({
      name: "line_totals",
      passed: false,
      expected: "line 2: 380.00",
      actual: "line 2: 285.00",
      message: "Line 2: 4 × 95.00 = 380.00, but the invoice prints 285.00.",
    });
  });

  it("allows 1 cent of rounding on a line total", () => {
    const lines = [line(amount("3"), amount("0.333"), "Vis", amount("1.00"))];
    expect(checkLineTotals(extractedInvoice({ lineItems: lines }))?.passed).toBe(true);
    const off = [line(amount("3"), amount("0.333"), "Vis", amount("1.02"))];
    expect(checkLineTotals(extractedInvoice({ lineItems: off }))?.passed).toBe(false);
  });

  it("checks only the lines with all three values, and says how many", () => {
    const lines = [line(amount("2"), amount("10.00"), "A", amount("20.00")), line(amount("1"), amount("5.00"), "B")];
    expect(checkLineTotals(extractedInvoice({ lineItems: lines }))).toMatchObject({
      passed: true,
      actual: "1 of 2 lines match",
    });
  });

  it("is skipped when no line has a printed total", () => {
    const lines = [line(amount("10"), amount("25.00")), line(amount("2"), amount("500.00"))];
    expect(checkLineTotals(extractedInvoice({ lineItems: lines }))).toBeNull();
    expect(checkLineTotals(extractedInvoice({ lineItems: [] }))).toBeNull();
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

  it("says when the HT matches neither sum, and names the wrong line total (facture_2)", () => {
    expect(checkLineItemsSum(botanica)).toMatchObject({
      passed: false,
      expected: "1040.00",
      actual: "1020.00",
      message:
        "The line items add up to 1020.00, but the total HT is 1040.00 (difference: -20.00). " +
        "The printed line totals add up to 925.00, which does not match the total HT either. " +
        "The invoice also prints a wrong total on line 2: see the line totals check.",
    });
  });

  it("points to a wrong quantity or price when the printed line totals match the HT", () => {
    // 4 × 59.00 misread: the printed total 236.00 and the HT agree with 4 × 59, not 4 × 95.
    const misread = extractedInvoice({
      totalHT: amount("336.00"),
      totalTTC: amount("403.20"),
      lineItems: [
        line(amount("1"), amount("100.00"), "A", amount("100.00")),
        line(amount("4"), amount("95.00"), "B", amount("236.00")),
      ],
    });
    expect(checkLineItemsSum(misread)?.message).toContain(
      "The printed line totals do add up to the total HT, so the quantity or unit price on line 2 may be wrong or misread",
    );
  });

  it("does not compare printed totals when a line has none", () => {
    const lines = [line(amount("1"), amount("100.00"), "A"), line(amount("4"), amount("95.00"), "B", amount("285.00"))];
    const check = checkLineItemsSum(extractedInvoice({ totalHT: amount("500.00"), lineItems: lines }));
    expect(check?.message).toContain("The invoice also prints a wrong total on line 2: see the line totals check.");
    expect(check?.message).not.toMatch(/printed line totals add up/);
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
    expect(vat(ht, ttc)).toMatchObject({
      passed: true,
      expected: "20%, 10% or 5.5% (rates on 2024-03-15)",
      message: expect.stringContaining(rate),
    });
  });

  // facture_3: a 2009 invoice at 19.6%, the French standard rate from April 2000 to 2013.
  const dated = (date: string | null, ht: string, ttc: string) =>
    checkVatRatePlausible(
      extractedInvoice({
        date: date === null ? missingText("Illegible") : text(date),
        totalHT: amount(ht),
        totalTTC: amount(ttc),
        lineItems: [],
      }),
    );

  it("uses the rates in force on the invoice date", () => {
    expect(dated("2009-09-17", "338.95", "405.38")).toMatchObject({
      passed: true,
      expected: "19.6% or 5.5% (rates on 2009-09-17)",
      message: "The VAT rate matches 19.6% (rates on 2009-09-17).",
    });
    expect(dated("2009-09-17", "1000.00", "1200.00")?.passed).toBe(false); // 20% did not exist yet
    expect(dated("2013-06-01", "1000.00", "1070.00")?.passed).toBe(true); // 7%, 2012-2013 only
    expect(dated("2014-01-01", "1000.00", "1196.00")?.passed).toBe(false); // 19.6% ended on 31/12/2013
    expect(dated("1998-01-01", "1000.00", "1206.00")?.passed).toBe(true); // 20.6%
  });

  it("uses today's rates when the date is unknown, and says so", () => {
    expect(dated(null, "1000.00", "1196.00")).toMatchObject({
      passed: false,
      expected: "20%, 10% or 5.5% (today's rates, invoice date unknown)",
    });
  });

  it("is skipped for a date before the known rates", () => {
    expect(dated("1990-05-01", "1000.00", "1186.00")).toBeNull();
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
