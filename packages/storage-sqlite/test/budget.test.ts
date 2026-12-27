import { addManualTransaction, budgetStatus, type ManualEntryInput } from "@oiko/core";
import { describe, expect, it } from "vitest";
import { newRepo } from "./helpers";

const pay = (date: string, amount: number, subcategory: string | null): ManualEntryInput => ({
  kind: "payment",
  date,
  amount,
  category: "食費",
  subcategory,
  fromAccount: "財布",
  toAccount: null,
  store: "",
  item: "",
  memo: "",
});

describe("月の予算（011 US1）", () => {
  it("内訳の支出も大カテゴリの予算に数え、ほかの月は数えない", async () => {
    const { repo } = await newRepo();
    await addManualTransaction(repo, pay("2026-12-01", 700, null), "a");
    await addManualTransaction(repo, pay("2026-12-31", 500, "外食"), "b");
    await addManualTransaction(repo, pay("2026-11-30", 9000, "外食"), "c");
    const food = (await repo.listCategories()).find((c) => c.name === "食費");
    if (!food) throw new Error("食費がありません");
    expect(food.budget).toBeNull();
    await repo.updateCategory(food.id, { budget: 1000 });
    const status = budgetStatus(
      await repo.listCategories(),
      (await repo.monthlySummary("2026-12")).expenseByCategory,
    );
    expect(status).toEqual([{ categoryId: food.id, name: "食費", budget: 1000, spent: 1200, rest: -200 }]);
    await repo.updateCategory(food.id, { budget: null });
    expect(budgetStatus(await repo.listCategories(), [])).toEqual([]);
  });

  it("支出のない予算は全額が残る", async () => {
    const { repo } = await newRepo();
    const id = await repo.createCategory({ kind: "expense", parentId: null, name: "交通" });
    await repo.updateCategory(id, { budget: 3000 });
    expect(budgetStatus(await repo.listCategories(), [])[0]).toMatchObject({ spent: 0, rest: 3000 });
  });

  it("整数でない額・0 以下、内訳・収入のカテゴリには設定できない", async () => {
    const { repo } = await newRepo();
    const top = await repo.createCategory({ kind: "expense", parentId: null, name: "食費" });
    const sub = await repo.createCategory({ kind: "expense", parentId: top, name: "外食" });
    const income = await repo.createCategory({ kind: "income", parentId: null, name: "給与" });
    for (const budget of [0, -1, 1.5, Number.NaN])
      await expect(repo.updateCategory(top, { budget })).rejects.toThrow("1 円以上の整数");
    await expect(repo.updateCategory(sub, { budget: 100 })).rejects.toThrow("大カテゴリ");
    await expect(repo.updateCategory(income, { budget: 100 })).rejects.toThrow("支出");
  });
});
