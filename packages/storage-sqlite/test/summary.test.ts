import { describe, expect, it } from "vitest";
import { importFixture, newRepo } from "./helpers";

describe("月次集計（US2）", () => {
  it("集計除外・振替・残高調整を除いて収支を計算する", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const oct = await repo.monthlySummary("2026-10");
    expect(oct).toMatchObject({ income: 300000, expense: 110071, balance: 189929 });
    const byCat = Object.fromEntries(oct.expenseByCategory.map((c) => [c.key, c.amount]));
    expect(byCat).toEqual({
      住まい: 80000,
      税金: 14500,
      "美容・衣服": 5500,
      交通: 3710,
      交際費: 3480,
      食費: 2400,
      日用雑貨: 481,
    });
    expect(oct.expenseBySubcategory.find((s) => s.key === "食費 / 2人の食費")?.amount).toBe(2400);
    expect(oct.expenseByPerson).toEqual([{ id: null, key: "未設定", amount: 110071 }]);
  });

  it("月の一覧と空の月", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    expect(await repo.listMonths()).toEqual(["2026-11", "2026-10"]);
    expect(await repo.monthlySummary("2026-01")).toMatchObject({
      income: 0,
      expense: 0,
      expenseByCategory: [],
    });
  });
});
