import { describe, expect, it } from "vitest";
import { importFixture, newRepo } from "./helpers";

describe("カテゴリ（US4）", () => {
  it("新しいカテゴリを作り、取引を移すと集計に反映される", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const sub = await repo.createCategory({ kind: "expense", parentId: null, name: "サブスク" });
    const ai = await repo.createCategory({ kind: "expense", parentId: sub, name: "AI サービス" });
    const tx = (await repo.listTransactions({ keyword: "AI SERVICE" }))[0];
    await repo.updateTransaction(tx?.id as number, { categoryId: ai });
    const nov = await repo.monthlySummary("2026-11");
    expect(nov.expenseByCategory.find((c) => c.key === "サブスク")?.amount).toBe(3610);
    expect((await repo.listTransactions({ keyword: "AI SERVICE" }))[0]).toMatchObject({
      category: "サブスク",
      subcategory: "AI サービス",
    });
  });

  it("名称変更は紐づく取引すべてに反映される", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const food = (await repo.listCategories()).find((c) => c.name === "食費" && c.parentId === null);
    await repo.updateCategory(food?.id as number, { name: "たべもの" });
    const rows = await repo.listTransactions({ categoryId: food?.id as number });
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.category === "たべもの")).toBe(true);
  });

  it("取引が紐づくカテゴリは移動先なしでは削除できない", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const cats = await repo.listCategories();
    const food = cats.find((c) => c.name === "食費" && c.parentId === null);
    const misc = cats.find((c) => c.name === "日用雑貨" && c.parentId === null);
    await expect(repo.deleteCategory(food?.id as number)).rejects.toThrow(/移動先/);
    await repo.deleteCategory(food?.id as number, misc?.id as number);
    expect((await repo.listCategories()).some((c) => c.name === "食費")).toBe(false);
    expect(
      (await repo.monthlySummary("2026-10")).expenseByCategory.find((c) => c.key === "日用雑貨")?.amount,
    ).toBe(481 + 2400);
  });

  it("重複名・種類違いの親は拒否する", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    await expect(repo.createCategory({ kind: "expense", parentId: null, name: "食費" })).rejects.toThrow(
      /既に/,
    );
    const salary = (await repo.listCategories()).find((c) => c.name === "給与所得");
    await expect(
      repo.createCategory({ kind: "expense", parentId: salary?.id as number, name: "x" }),
    ).rejects.toThrow();
  });
});
