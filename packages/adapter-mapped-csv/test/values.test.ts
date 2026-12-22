import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseAmount, parseDate } from "../src/values";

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

describe("parseAmount", () => {
  it.each([
    ["1,234", 1234],
    ["¥1,234", 1234],
    ["1234円", 1234],
    ["-550", -550],
    ["△550", -550],
    ["▲550", -550],
    ["(550)", -550],
    ["+100", 100],
    ["０", 0],
  ])("%s → %d", (raw, want) => expect(parseAmount(raw)).toBe(want));

  it("空は null、小数や文字は NaN", () => {
    expect(parseAmount("  ")).toBeNull();
    expect(parseAmount("12.5")).toBeNaN();
    expect(parseAmount("abc")).toBeNaN();
  });

  it("性質: カンマ区切りで書いた整数を元に戻せる", () => {
    fc.assert(
      fc.property(fc.integer({ min: -10_000_000, max: 10_000_000 }), (n) => {
        expect(parseAmount(n.toLocaleString("en-US"))).toBe(n);
      }),
    );
  });
});
