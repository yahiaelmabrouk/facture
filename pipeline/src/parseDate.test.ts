import { describe, expect, it } from "vitest";
import { parseDate } from "./parseDate";

describe("parseDate", () => {
  it.each([
    ["2024-03-15", "2024-03-15"],
    ["2024/3/5", "2024-03-05"],
    ["15/03/2024", "2024-03-15"],
    ["03/06/26", "2026-06-03"], // French order: 3 June, not 6 March
    ["3/6/2026", "2026-06-03"],
    ["17.09.2009", "2009-09-17"],
    ["17-09-09", "2009-09-17"],
    ["12 / 06 / 2026", "2026-06-12"],
    ["31/12/99", "1999-12-31"], // 70-99 -> 19xx
    ["01/01/69", "2069-01-01"], // 00-69 -> 20xx
    ["3 juin 2026", "2026-06-03"],
    ["1er mars 2026", "2026-03-01"],
    ["Le 28 Mai 2026", "2026-05-28"],
    ["15 déc. 2024", "2024-12-15"],
    ["15 DECEMBRE 2024", "2024-12-15"],
    ["5 août 26", "2026-08-05"],
    ["  29/02/2024 ", "2024-02-29"], // leap year
  ])("reads %j as %s", (raw, expected) => {
    expect(parseDate(raw)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ["06/15/2026", "not a real date"], // US order: month 15 does not exist, refused, never swapped
    ["31/02/2024", "not a real date"],
    ["29/02/2023", "not a real date"],
    ["2024-13-01", "not a real date"],
    ["15 smarch 2024", "unknown month name"],
    ["June 3, 2026", "date format not recognized"],
    ["03/06", "date format not recognized"], // no year: never guessed
    ["03/06/26 - 03/07/26", "date format not recognized"],
    ["", "date format not recognized"],
  ])("refuses %j (%s) and quotes it in the reason", (raw, why) => {
    const result = parseDate(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(new RegExp(`^Printed date "${escape(raw)}": ${why}`));
  });
});

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}
