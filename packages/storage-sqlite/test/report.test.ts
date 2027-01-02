import { addManualTransaction, type ManualEntryInput, weeklyFacts } from "@oiko/core";
import { describe, expect, it } from "vitest";
import { importFixture, newRepo } from "./helpers";

type Repo = Awaited<ReturnType<typeof newRepo>>["repo"];
let seq = 0;
const add = (repo: Repo, date: string, amount: number, extra: Partial<ManualEntryInput> = {}) =>
  addManualTransaction(
    repo,
    {
      kind: "payment",
      date,
      amount,
      category: "食費",
      subcategory: null,
      fromAccount: "財布",
      toAccount: null,
      store: "",
      item: "",
      memo: "",
      ...extra,
    },
    `r${++seq}`,
  );

describe("週の集計（012）", () => {
  it("週の内側だけを数え、前の週と比べ、予算は月初から週の最終日まで数える", async () => {
    const { repo } = await newRepo();
    await add(repo, "2026-12-01", 100);
    await add(repo, "2026-12-13", 1000);
    await add(repo, "2026-12-14", 2000, { subcategory: "2人の外食", store: "定食屋" });
    await add(repo, "2026-12-20", 3000, { store: "ﾌﾘｺﾐ ヤマダ タロウ" });
    await add(repo, "2026-12-21", 9999);
    await add(repo, "2026-12-15", 5000, { kind: "transfer", category: null, toAccount: "銀行" });
    const food = (await repo.listCategories()).find((c) => c.name === "食費");
    await repo.updateCategory(food?.id ?? 0, { budget: 6000 });

    const f = await weeklyFacts(
      repo,
      { from: "2026-12-14", to: "2026-12-20" },
      { people: ["はなこ"], assigned: {} },
    );
    expect(f).toMatchObject({ count: 2, expense: 5000, previousExpense: 1000, income: 0 });
    expect(f.owners).toEqual([
      { name: "二人共通", amount: 2000, previous: 0 },
      { name: "はなこ", amount: 0, previous: 0 },
      { name: "割り振りなし", amount: 3000, previous: 1000 },
    ]);
    expect(f.overBudget).toMatchObject([{ spent: 6100, rest: -100 }]);
    expect(JSON.stringify(f)).not.toContain("ヤマダ");
  });

  it("最後の更新日時は、手入力と新しい明細のなかった取り込みを数えない", async () => {
    const { repo, driver } = await newRepo();
    await add(repo, "2026-12-01", 100);
    expect(await repo.lastImportAt()).toBeNull();
    await importFixture(repo);
    const first = await repo.lastImportAt();
    expect(first).not.toBeNull();
    await driver.execute("UPDATE import_batches SET imported_at = '2020-01-01T00:00:00.000Z'");
    await importFixture(repo);
    expect(await repo.lastImportAt()).toBe("2020-01-01T00:00:00.000Z");
  });
});
