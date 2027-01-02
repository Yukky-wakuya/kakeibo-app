import { describe, expect, it } from "vitest";
import { type LedgerRow, likelyCharge, planLink } from "../src";

const row = (id: number, amount: number, more: Partial<LedgerRow> = {}): LedgerRow => ({
  id,
  kind: "payment",
  date: "2026-12-01",
  amount,
  fromAccount: "カード",
  toAccount: null,
  categoryId: null,
  categoryKind: "expense",
  category: null,
  subcategory: null,
  item: "",
  memo: "",
  store: "",
  includeInTotals: true,
  sourceKind: "a",
  sourceLabel: "A",
  link: null,
  exclusionRuleId: null,
  classifyByItem: false,
  originalDate: null,
  originalItem: null,
  originalStore: null,
  ...more,
});
const income = (id: number, amount: number, toAccount = "銀行") =>
  row(id, amount, { kind: "income", fromAccount: null, toAccount });

describe("選んだ取引を組にする（015 US2）", () => {
  it("重複: 集計に使う側を選べる（既定は先に取り込んだ方）", () => {
    const rows = [row(2, 100), row(1, 100)];
    expect(planLink(rows, { kind: "duplicate" })).toEqual({
      kind: "duplicate",
      countedRole: "first",
      members: [
        { transactionId: 1, role: "first" },
        { transactionId: 2, role: "second" },
      ],
    });
    expect(planLink(rows, { kind: "duplicate", mainId: 2 }).countedRole).toBe("second");
    expect(() => planLink([row(1, 100), income(2, 100)], { kind: "duplicate" })).toThrow("2 件");
    expect(() => planLink([row(1, 100)], { kind: "duplicate" })).toThrow("2 件");
  });

  it("振替: 出金と入金の 2 件か、相手の記録がない 1 件", () => {
    expect(planLink([income(2, 100), row(1, 100)], { kind: "transfer" })).toMatchObject({
      countedRole: "none",
      members: [
        { transactionId: 2, role: "in" },
        { transactionId: 1, role: "out" },
      ],
    });
    expect(planLink([row(1, 100)], { kind: "transfer" }).members).toHaveLength(1);
    expect(() => planLink([row(1, 100), row(2, 100)], { kind: "transfer" })).toThrow("1 件ずつ");
    expect(() => planLink([row(1, 100), income(2, 100, "カード")], { kind: "transfer" })).toThrow("違う口座");
  });

  it("照合: 請求を選び、ほかは明細になる", () => {
    const rows = [row(1, 544), row(2, -63), row(3, 481)];
    expect(likelyCharge(rows)).toBe(3);
    expect(planLink(rows, { kind: "overlap", mainId: 3, prefer: "charge" })).toEqual({
      kind: "overlap",
      countedRole: "charge",
      members: [
        { transactionId: 1, role: "detail" },
        { transactionId: 2, role: "detail" },
        { transactionId: 3, role: "charge" },
      ],
    });
    expect(() => planLink(rows, { kind: "overlap" })).toThrow("どれが請求か");
  });

  it("結びつけ済みの取引と、支出・収入以外は組にできない", () => {
    const link = { id: 1, kind: "transfer" as const, role: "out", counted: false };
    expect(() => planLink([row(1, 100, { link })], { kind: "transfer" })).toThrow("先に解除");
    expect(() => planLink([row(1, 100, { kind: "transfer" })], { kind: "transfer" })).toThrow("支出と収入");
  });
});
