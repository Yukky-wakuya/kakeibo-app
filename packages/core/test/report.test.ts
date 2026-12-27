import { describe, expect, it } from "vitest";
import { addDays, dueWeek, previousWeek, type WeeklyFacts, weeklyReport, weekOf } from "../src";

describe("週の計算（012）", () => {
  it("月曜から日曜を 1 週とし、月・年をまたぐ", () => {
    const week = { from: "2026-12-21", to: "2026-12-27" };
    for (let i = 0; i < 7; i++) expect(weekOf(addDays("2026-12-21", i))).toEqual(week);
    expect(weekOf("2027-01-01")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(previousWeek("2027-01-04")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
  });

  it("今週に入ってから記録が更新されたときだけ、前の週を 1 度送る", () => {
    const today = "2026-12-23";
    const week = { from: "2026-12-14", to: "2026-12-20" };
    expect(dueWeek({ today, lastUpdate: "2026-12-21", reportedWeek: null })).toEqual(week);
    expect(dueWeek({ today, lastUpdate: "2026-12-23", reportedWeek: "2026-12-07" })).toEqual(week);
    expect(dueWeek({ today, lastUpdate: "2026-12-20", reportedWeek: null })).toBeNull();
    expect(dueWeek({ today, lastUpdate: null, reportedWeek: null })).toBeNull();
    expect(dueWeek({ today, lastUpdate: "2026-12-23", reportedWeek: "2026-12-14" })).toBeNull();
  });
});

const facts: WeeklyFacts = {
  from: "2026-12-14",
  to: "2026-12-20",
  count: 3,
  income: 0,
  expense: 12000,
  previousIncome: 0,
  previousExpense: 15000,
  categories: [{ name: "食費", amount: 12000, previous: 15000 }],
  budgets: [
    { categoryId: 1, name: "食費", budget: 30000, spent: 31000, rest: -1000 },
    { categoryId: 2, name: "交通", budget: 5000, spent: 0, rest: 5000 },
  ],
  largest: [{ date: "2026-12-15", store: "スーパーみどり", amount: 8000 }],
};

describe("レポートの本文（012）", () => {
  it("数字・コメント・予算・大きな支出を段落に分けて書く", () => {
    const r = weeklyReport(facts, "食費が落ち着きました。");
    expect(r.title).toBe("Oiko 週間レポート 12/14〜12/20");
    expect(r.body.split("\n\n")).toEqual([
      "支出 ¥12,000（前の週より ¥3,000 少ない）\n収入 ¥0（前の週と同じ）",
      "食費が落ち着きました。",
      "カテゴリ別の支出\n・食費 ¥12,000（前の週 ¥15,000）",
      "12月の予算（12/20 まで）\n・食費 ¥31,000 / ¥30,000（⚠ ¥1,000 超過）\n・交通 ¥0 / ¥5,000（残り ¥5,000）",
      "大きな支出\n・12/15 スーパーみどり ¥8,000",
    ]);
  });
  it("コメント・予算がなければ段落ごと省く", () => {
    const r = weeklyReport({ ...facts, budgets: [] }, null);
    expect(r.body.split("\n\n")).toHaveLength(3);
  });
});
