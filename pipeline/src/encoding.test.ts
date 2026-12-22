import { describe, expect, it } from "vitest";
import { looksGarbled, repairEncoding } from "./encoding";

// How a UTF-8 string looks once decoded as Windows-1252, built here so the tests
// don't depend on hand-typed mojibake.
const CP1252_HIGH = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ";
function mojibake(text: string): string {
  return [...new TextEncoder().encode(text)]
    .map((byte) => (byte >= 0x80 && byte <= 0x9f ? CP1252_HIGH[byte - 0x80] : String.fromCharCode(byte)))
    .join("");
}

describe("repairEncoding", () => {
  it("leaves a clean French invoice unchanged", () => {
    const clean = "Facture n° 42 — Électrovanne 60 µm, cœur ÂGE « Payable à réception » : 1 167,40 € HT";
    expect(repairEncoding(clean)).toEqual({ text: clean, repairedCount: 0, damagedCount: 0 });
  });

  it("repairs the garbled text of invoice 4", () => {
    expect(repairEncoding("Date d'Ã©mission : 28 mai 2026").text).toBe("Date d'émission : 28 mai 2026");
    expect(repairEncoding("Facture nÂ° HF-2026-1043").text).toBe("Facture n° HF-2026-1043");
    expect(repairEncoding("P.U. 187,40 â‚¬").text).toBe("P.U. 187,40 €");
  });

  it.each([
    "Électrovanne 4/3 centre fermé — 220 V",
    "Manomètre glycérine Ø100, filtre 60 µm",
    "Œuvre, cœur, « guillemets », l’apostrophe, … et ™",
    "Total T.T.C. 1 400,88 €",
  ])("round-trips %s", (original) => {
    expect(repairEncoding(mojibake(original))).toMatchObject({ text: original, damagedCount: 0 });
  });

  it("counts each repaired sequence", () => {
    expect(repairEncoding(mojibake("é è €")).repairedCount).toBe(3);
  });

  it("restores à when its no-break space became a normal space, only in a corrupted text", () => {
    expect(repairEncoding("Payable Ã  rÃ©ception").text).toBe("Payable à réception");
    expect(repairEncoding("Payable Ã rÃ©ception").text).toBe("Payable à réception");
    expect(repairEncoding("Payable Ã  reception")).toMatchObject({ text: "Payable Ã  reception", repairedCount: 0 });
  });

  it("reports what it cannot repair: a lost byte, a box, a replacement char", () => {
    expect(repairEncoding("187,40 â■¬").damagedCount).toBe(1); // the "‚" byte was drawn as a box
    expect(repairEncoding("Ã■lectrovanne").damagedCount).toBe(1);
    expect(repairEncoding("Total Ã").damagedCount).toBe(1);
    expect(repairEncoding("Fact\uFFFDre").damagedCount).toBe(1);
  });

  it("repairs what it can and still reports the rest", () => {
    const result = repairEncoding("Date d'Ã©mission · Total 562,20 â■¬");
    expect(result.text).toBe("Date d'émission · Total 562,20 â■¬");
    expect(result).toMatchObject({ repairedCount: 1, damagedCount: 1 });
  });

  it("never touches a sequence that is not valid UTF-8", () => {
    // Ã followed by a letter is real text (e.g. Portuguese), not a broken sequence.
    expect(repairEncoding("SÃO PAULO")).toEqual({ text: "SÃO PAULO", repairedCount: 0, damagedCount: 0 });
  });
});

describe("looksGarbled", () => {
  it("flags the text layer of invoice 4", () => {
    expect(looksGarbled("Facture nÂ° HF-2026-1043 â nn Date d'Ã©mission : 28 mai 2026")).toBe(true);
  });

  it("does not flag clean text or a single odd character", () => {
    expect(looksGarbled("Facture n° 42 — Électrovanne 1 167,40 €")).toBe(false);
    expect(looksGarbled("Réf. Ã")).toBe(false);
  });
});
