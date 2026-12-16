import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { findDuplicatePairs, findTransferPairs, type PairItem, storeDistance } from "../src/pairing";
import { dayNumber } from "../src/reconcile";

let next = 1;
const item = (p: Partial<PairItem>): PairItem => ({
  id: next++,
  date: "2026-11-01",
  amount: 1000,
  kind: "payment",
  fromAccount: "楽天カード",
  toAccount: null,
  store: "",
  sourceKind: "zaim-csv",
  ...p,
});

describe("findDuplicatePairs", () => {
  it("取込元が違う同じ口座・金額の 2 件を組にする。同じ取込元どうしは組にしない", () => {
    const a = item({ store: "スーパーみどり" });
    const b = item({ store: "スーパーみどり" });
    const c = item({ store: "スーパーみどり", sourceKind: "mapped:rakuten-card" });
    expect(findDuplicatePairs([a, b, c], 2)).toEqual([{ firstId: a.id, secondId: c.id, ambiguous: true }]);
  });

  it("日付が近い → お店が近い順に 1 対 1 で割り当てる", () => {
    const z1 = item({ date: "2026-11-01", store: "カフェそら" });
    const z2 = item({ date: "2026-11-03", store: "パン屋" });
    const c1 = item({ date: "2026-11-03", store: "パン屋", sourceKind: "mapped:x" });
    const c2 = item({ date: "2026-11-01", store: "ｶﾌｪそら", sourceKind: "mapped:x" });
    expect(findDuplicatePairs([z1, z2, c1, c2], 3)).toEqual([
      { firstId: z1.id, secondId: c2.id, ambiguous: false },
      { firstId: z2.id, secondId: c1.id, ambiguous: false },
    ]);
  });

  it("口座・金額・日付の幅が違えば組にしない。0 円も組にしない", () => {
    const a = item({});
    const others = [
      item({ fromAccount: "別のカード", sourceKind: "x" }),
      item({ amount: 999, sourceKind: "x" }),
      item({ date: "2026-11-04", sourceKind: "x" }),
    ];
    expect(findDuplicatePairs([a, ...others], 2)).toEqual([]);
    expect(findDuplicatePairs([item({ amount: 0 }), item({ amount: 0, sourceKind: "x" })], 2)).toEqual([]);
  });
});

describe("findTransferPairs", () => {
  it("別口座の同額の支出と収入を組にする", () => {
    const out = item({ fromAccount: "A 銀行", amount: 50000, date: "2026-11-10" });
    const inn = item({
      kind: "income",
      fromAccount: null,
      toAccount: "B 銀行",
      amount: 50000,
      date: "2026-11-11",
    });
    const self = item({
      kind: "income",
      fromAccount: null,
      toAccount: "A 銀行",
      amount: 50000,
      date: "2026-11-10",
    });
    expect(findTransferPairs([out, inn, self], 3)).toEqual([
      { firstId: out.id, secondId: inn.id, ambiguous: false },
    ]);
  });

  it("性質: 組は 1 対 1 で、条件を満たす", () => {
    const arb = fc.record({
      income: fc.boolean(),
      account: fc.constantFrom("A", "B", "C"),
      amount: fc.constantFrom(0, 1000, 2000),
      day: fc.integer({ min: 1, max: 20 }),
    });
    fc.assert(
      fc.property(fc.array(arb, { maxLength: 16 }), (xs) => {
        const items = xs.map((x, i) =>
          item({
            id: i + 1,
            kind: x.income ? "income" : "payment",
            fromAccount: x.income ? null : x.account,
            toAccount: x.income ? x.account : null,
            amount: x.amount,
            date: `2026-11-${String(x.day).padStart(2, "0")}`,
          }),
        );
        const byId = new Map(items.map((i) => [i.id, i]));
        const seen = new Set<number>();
        for (const p of findTransferPairs(items, 2)) {
          const o = byId.get(p.firstId) as PairItem;
          const n = byId.get(p.secondId) as PairItem;
          expect(o.kind).toBe("payment");
          expect(n.kind).toBe("income");
          expect(o.amount).toBe(n.amount);
          expect(o.amount).toBeGreaterThan(0);
          expect(o.fromAccount).not.toBe(n.toAccount);
          expect(Math.abs(dayNumber(o.date) - dayNumber(n.date))).toBeLessThanOrEqual(2);
          expect(seen.has(o.id) || seen.has(n.id)).toBe(false);
          seen.add(o.id);
          seen.add(n.id);
        }
      }),
    );
  });
});

describe("storeDistance", () => {
  it("全角半角・空白・包含を同じとみなす", () => {
    expect(storeDistance("ｶﾌｪ そら", "カフェそら")).toBe(0);
    expect(storeDistance("楽天24", "楽天24 ドリンク館")).toBe(0);
    expect(storeDistance("A", "B")).toBe(1);
  });
});
