import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { dayNumber } from "../src/dates";
import { findOverlapCandidates, type MatchItem } from "../src/reconcile";

const d = (id: number, date: string, amount: number): MatchItem => ({ id, date, amount });

describe("findOverlapCandidates", () => {
  it("1 件 ⇄ 1 件（請求が翌日）", () => {
    expect(
      findOverlapCandidates([d(1, "2026-10-10", 1600)], [d(9, "2026-10-11", 1600)], { windowDays: 7 }),
    ).toEqual([{ chargeId: 9, detailIds: [1], ambiguous: false }]);
  });

  it("マイナスを含む複数の明細の合計 ⇄ 1 件の請求", () => {
    const details = [d(1, "2026-10-12", 650), d(2, "2026-10-12", 650), d(3, "2026-10-12", -700)];
    expect(findOverlapCandidates(details, [d(9, "2026-10-13", 600)], { windowDays: 7 })).toEqual([
      { chargeId: 9, detailIds: [1, 2, 3], ambiguous: false },
    ]);
  });

  it("請求が明細より前でも許容幅内なら結びつける。幅の外は使わない", () => {
    const details = [d(1, "2026-10-21", 2920), d(2, "2026-10-21", -20), d(3, "2026-11-20", 2900)];
    expect(findOverlapCandidates(details, [d(9, "2026-10-14", 2900)], { windowDays: 7 })).toEqual([
      { chargeId: 9, detailIds: [1, 2], ambiguous: false },
    ]);
    expect(findOverlapCandidates(details, [d(9, "2026-10-14", 2900)], { windowDays: 6 })).toEqual([]);
  });

  it("0 円の明細は使わない", () => {
    const details = [d(1, "2026-10-21", 0), d(2, "2026-10-21", 2900)];
    expect(
      findOverlapCandidates(details, [d(9, "2026-10-21", 2900)], { windowDays: 7 })[0]?.detailIds,
    ).toEqual([2]);
  });

  it("件数の少ない組み合わせを優先し、同点の別解は要確認にする", () => {
    const details = [
      d(1, "2026-11-05", 880),
      d(2, "2026-11-09", 880),
      d(3, "2026-11-07", 500),
      d(4, "2026-11-07", 380),
    ];
    expect(findOverlapCandidates(details, [d(9, "2026-11-07", 880)], { windowDays: 7 })).toEqual([
      { chargeId: 9, detailIds: [1], ambiguous: true },
    ]);
  });

  it("同じ明細を二度使わない", () => {
    const details = [d(1, "2026-10-10", 1000)];
    const charges = [d(8, "2026-10-11", 1000), d(9, "2026-10-12", 1000)];
    expect(findOverlapCandidates(details, charges, { windowDays: 7 })).toEqual([
      { chargeId: 8, detailIds: [1], ambiguous: false },
    ]);
  });

  it("性質: 候補の合計は請求と一致し、許容幅内で、明細の重複がない", () => {
    const item = fc.record({
      day: fc.integer({ min: 0, max: 40 }),
      amount: fc.integer({ min: -500, max: 3000 }),
    });
    fc.assert(
      fc.property(fc.array(item, { maxLength: 14 }), fc.array(item, { maxLength: 5 }), (ds, cs) => {
        const date = (n: number) => new Date(Date.UTC(2026, 9, 1 + n)).toISOString().slice(0, 10);
        const details = ds.map((x, i) => d(i + 1, date(x.day), x.amount));
        const charges = cs.map((x, i) => d(100 + i, date(x.day), x.amount));
        const out = findOverlapCandidates(details, charges, { windowDays: 5, maxGroupSize: 4 });
        const seen = new Set<number>();
        for (const c of out) {
          const charge = charges.find((x) => x.id === c.chargeId) as MatchItem;
          const members = c.detailIds.map((id) => details.find((x) => x.id === id) as MatchItem);
          expect(members.reduce((s, m) => s + m.amount, 0)).toBe(charge.amount);
          expect(members.length).toBeLessThanOrEqual(4);
          for (const m of members) {
            expect(Math.abs(dayNumber(m.date) - dayNumber(charge.date))).toBeLessThanOrEqual(5);
            expect(m.amount).not.toBe(0);
            expect(seen.has(m.id)).toBe(false);
            seen.add(m.id);
          }
        }
      }),
    );
  });
});
