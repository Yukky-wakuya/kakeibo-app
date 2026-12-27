import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseDate } from "../src/values";

describe("parseDate", () => {
  it.each([
    ["2026/1/5", "2026-01-05"],
    ["2026-01-05", "2026-01-05"],
    ["2026.1.5", "2026-01-05"],
    ["20260105", "2026-01-05"],
    ["2026年1月5日", "2026-01-05"],
    ["２０２６/０１/０５", "2026-01-05"],
    ["2026/01/05 12:34", "2026-01-05"],
  ])("%s → %s", (raw, want) => expect(parseDate(raw)).toBe(want));

  it.each(["2026/2/30", "2026/13/1", "合計", "", "26/1/5"])("%s は解釈しない", (raw) =>
    expect(parseDate(raw)).toBeNull(),
  );

  it("性質: 正しい日付はどの表記でも同じ値になる", () => {
    fc.assert(
      fc.property(
        fc.date({ min: new Date("2000-01-01"), max: new Date("2099-12-31"), noInvalidDate: true }),
        (d) => {
          const y = d.getUTCFullYear();
          const m = d.getUTCMonth() + 1;
          const day = d.getUTCDate();
          const iso = d.toISOString().slice(0, 10);
          expect(parseDate(`${y}/${m}/${day}`)).toBe(iso);
          expect(parseDate(iso.replaceAll("-", ""))).toBe(iso);
          expect(parseDate(`${y}年${m}月${day}日`)).toBe(iso);
        },
      ),
    );
  });
});
