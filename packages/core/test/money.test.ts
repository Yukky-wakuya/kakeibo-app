import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseYen, yen } from "../src";

describe("parseYen", () => {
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
    ["－１２，３００円", -12300],
    ["-0", 0],
  ])("%s → %d", (raw, want) => expect(parseYen(raw)).toBe(want));

  it("空は null、小数や文字は NaN", () => {
    expect(parseYen("  ")).toBeNull();
    expect(parseYen("12.5")).toBeNaN();
    expect(parseYen("abc")).toBeNaN();
  });

  it("表示した金額をそのまま読み戻せる", () => {
    for (const n of [0, 5, -1234567]) expect(parseYen(yen(n))).toBe(n);
  });

  it("性質: カンマ区切りで書いた整数を元に戻せる", () => {
    fc.assert(
      fc.property(fc.integer({ min: -10_000_000, max: 10_000_000 }), (n) => {
        expect(parseYen(n.toLocaleString("en-US"))).toBe(n);
      }),
    );
  });
});
