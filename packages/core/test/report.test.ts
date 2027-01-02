import { describe, expect, it } from "vitest";
import {
  type Category,
  dueWeek,
  ownerResolver,
  SHARED,
  UNASSIGNED,
  type WeeklyFacts,
  weeklyReport,
} from "../src";

describe("送る週の判定（012）", () => {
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
  owners: [
    { name: "二人共通", amount: 8000, previous: 15000 },
    { name: "はなこ", amount: 4000, previous: 0 },
  ],
  overBudget: [{ categoryId: 1, name: "食費", budget: 30000, spent: 31000, rest: -1000 }],
};

describe("レポートの本文（012・020）", () => {
  const body = (f: Partial<WeeklyFacts>, comment: string | null) =>
    weeklyReport({ ...facts, ...f }, comment).body.split("\n\n");
  it("共通・個人の支出と予算オーバーを書き、最後にコメントを付ける", () => {
    expect(weeklyReport(facts, null).title).toBe("Oiko 週間レポート 12/14〜12/20");
    expect(body({}, "落ち着いた週でした。")).toEqual([
      "支出 ¥12,000（前の週より ¥3,000 少ない）\n収入 ¥0（前の週と同じ）",
      "支出の割り振り\n・二人共通 ¥8,000（前の週 ¥15,000）\n・はなこ ¥4,000（前の週 ¥0）",
      "⚠ 12月の予算オーバー（12/20 まで）\n・食費 ¥1,000 超過（¥31,000 / 予算 ¥30,000）",
      "落ち着いた週でした。",
    ]);
  });
  it("予算オーバーがなければそう書き、予算を決めていなければ触れない", () => {
    expect(body({ overBudget: [] }, null)[2]).toBe("12月の予算オーバーはありません（12/20 まで）");
    expect(body({ overBudget: null }, null)).toHaveLength(2);
  });
});

describe("支出の割り振り（020）", () => {
  const category = (id: number, name: string, parentId: number | null = null): Category => ({
    id,
    kind: "expense",
    parentId,
    name,
    sortOrder: id,
    hidden: false,
    color: null,
    icon: null,
    budget: null,
  });
  it("利用者の指定 → 名前 → 大カテゴリの順に決める", () => {
    const categories = [
      category(1, "食費"),
      category(2, "２人の食費", 1),
      category(3, "はなこの食費", 1),
      category(4, "住まい"),
      category(5, "家賃", 4),
      category(6, "たろうの部屋", 4),
    ];
    const owner = ownerResolver(categories, {
      people: ["はなこ", "たろう"],
      assigned: { 4: SHARED, 3: "消した人" },
    });
    expect([1, 2, 3, 4, 5, 6, null].map(owner)).toEqual([
      UNASSIGNED,
      SHARED,
      "はなこ",
      SHARED,
      SHARED,
      "たろう",
      UNASSIGNED,
    ]);
  });
});
