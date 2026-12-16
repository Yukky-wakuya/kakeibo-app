import { describe, expect, it } from "vitest";
import { assignOccurrences, computeContentKey } from "../src/identity";

describe("computeContentKey", () => {
  it("同じ列値なら同じキー、違えば違うキー", async () => {
    const a = await computeContentKey(["2026-10-01", "payment", "1200"]);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await computeContentKey(["2026-10-01", "payment", "1200"])).toBe(a);
    expect(await computeContentKey(["2026-10-01", "payment", "1201"])).not.toBe(a);
  });

  it("列の区切り位置が違えば別キー", async () => {
    expect(await computeContentKey(["a,b", "c"])).not.toBe(await computeContentKey(["a", "b,c"]));
  });
});

describe("assignOccurrences", () => {
  it("同一キーに出現順を振る", () => {
    const r = assignOccurrences([{ contentKey: "x" }, { contentKey: "y" }, { contentKey: "x" }]);
    expect(r.map((e) => e.occurrence)).toEqual([1, 1, 2]);
  });
});
