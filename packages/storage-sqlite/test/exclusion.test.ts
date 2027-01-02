import type { LedgerRepository, LedgerRow } from "@oiko/core";
import { isCounted, weeklyFacts } from "@oiko/core";
import { describe, expect, it } from "vitest";
import { importFixture, newRepo } from "./helpers";

const EVERY = { kind: null, categoryId: null, accountId: null, storePattern: "" };
const all = (repo: LedgerRepository) => repo.listTransactions({ sort: "import-order" });

describe("取引の日付の修正（017 US1）", () => {
  it("再取り込みしても増えず、直した日付のまま。元の日付に戻せる", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const before = await all(repo);
    const row = before.find((r) => r.kind === "payment" && r.date.startsWith("2026-10")) as LedgerRow;
    const october = (await repo.monthlySummary("2026-10")).expense;
    await repo.updateTransaction(row.id, { includeInTotals: true });
    const counted = (await repo.monthlySummary("2026-10")).expense;
    expect(counted).toBeGreaterThanOrEqual(october);

    await repo.updateTransaction(row.id, { date: "2026-09-30" });
    await repo.updateTransaction(row.id, { date: "2026-09-29" });
    expect(await importFixture(repo)).toMatchObject({ newCount: 0, existingCount: before.length });
    const after = await all(repo);
    expect(after).toHaveLength(before.length);
    expect(after.find((r) => r.id === row.id)).toMatchObject({ date: "2026-09-29", originalDate: row.date });
    expect((await repo.monthlySummary("2026-10")).expense).toBe(counted - row.amount);
    expect((await repo.monthlySummary("2026-09")).expense).toBe(row.amount);

    await repo.updateTransaction(row.id, { date: row.date });
    expect((await all(repo)).find((r) => r.id === row.id)).toMatchObject({
      date: row.date,
      originalDate: null,
    });
  });

  it("実在しない日付は受け付けない", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const [row] = await all(repo);
    await expect(repo.updateTransaction(row?.id as number, { date: "2026-02-30" })).rejects.toThrow("日付");
  });
});

describe("除外ルール（017 US2）", () => {
  it("カテゴリ: 内訳も含めて集計から外れ、消すと元に戻る。取引ごとの設定は変えない", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const before = await repo.monthlySummary("2026-10");
    const top = before.expenseByCategory[0];
    const id = await repo.createExclusionRule({ ...EVERY, categoryId: top?.id as number });
    const after = await repo.monthlySummary("2026-10");
    expect(after.expense).toBe(before.expense - (top?.amount ?? 0));
    expect(after.expenseByCategory.map((c) => c.id)).not.toContain(top?.id);
    const hit = (await all(repo)).filter((r) => r.exclusionRuleId === id);
    expect(hit.length).toBeGreaterThan(0);
    expect(hit.some((r) => r.includeInTotals)).toBe(true);
    expect(hit.some(isCounted)).toBe(false);
    expect((await repo.listExclusionRules())[0]).toMatchObject({ id, applied: hit.length });
    await repo.deleteExclusionRule(id);
    expect(await repo.monthlySummary("2026-10")).toEqual(before);
  });

  it("お店: 後から取り込んだ取引にも効き、表記ゆれをそろえて比べる", async () => {
    const { repo } = await newRepo();
    await repo.createExclusionRule({ ...EVERY, kind: "payment", storePattern: "通販ｻｲﾄＡ" });
    await importFixture(repo, "overlap.csv");
    const rows = (await all(repo)).filter((r) => r.store === "通販サイトA");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.exclusionRuleId !== null)).toBe(true);
    expect((await all(repo)).some((r) => r.exclusionRuleId === null)).toBe(true);
    const facts = await weeklyFacts(
      repo,
      { from: "2026-11-16", to: "2026-11-22" },
      { people: [], assigned: {} },
    );
    expect([facts.expense, facts.count]).toEqual([0, 0]);
  });

  it("条件はすべて満たすものだけ。種類・口座でも絞れる", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const account = (await repo.listAccounts()).find((a) => a.name === "たろうのカード");
    await repo.createExclusionRule({ ...EVERY, kind: "payment", accountId: account?.id as number });
    for (const r of await all(repo))
      expect(r.exclusionRuleId !== null).toBe(r.kind === "payment" && r.fromAccount === "たろうのカード");
    await repo.createExclusionRule({ ...EVERY, kind: "income" });
    expect((await repo.monthlySummary("2026-10")).income).toBe(0);
  });

  it("条件のないルールは作れない。使っているカテゴリ・口座は消せない", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    await expect(repo.createExclusionRule(EVERY)).rejects.toThrow("条件");
    await expect(repo.createExclusionRule({ ...EVERY, storePattern: " " })).rejects.toThrow("条件");
    const categories = await repo.listCategories();
    const sub = categories.find((c) => c.parentId !== null);
    const other = categories.find((c) => c.parentId === null && c.id !== sub?.parentId);
    const [account, target] = await repo.listAccounts();
    await repo.createExclusionRule({
      ...EVERY,
      categoryId: sub?.id as number,
      accountId: account?.id as number,
    });
    await expect(repo.deleteCategory(sub?.parentId as number, other?.id)).rejects.toThrow("除外ルール");
    await expect(repo.deleteAccount(account?.id as number, target?.id)).rejects.toThrow("除外ルール");
  });
});

describe("お店・品目の修正（018）", () => {
  it("再取り込みしても増えず戻らない。元の名前に戻せて、除外ルールは直した名前で判定する", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const before = await all(repo);
    const row = before.find((r) => r.kind === "payment" && r.store) as LedgerRow;
    await repo.createExclusionRule({ ...EVERY, storePattern: "直したお店" });
    await repo.updateTransaction(row.id, { store: "直したお店", item: "りんご" });
    expect((await importFixture(repo)).newCount).toBe(0);
    const edited = (await all(repo)).find((r) => r.id === row.id);
    expect(edited).toMatchObject({
      store: "直したお店",
      originalStore: row.store,
      item: "りんご",
      originalItem: row.item,
    });
    expect(edited?.exclusionRuleId).not.toBeNull();
    await repo.updateTransaction(row.id, { store: row.store, item: row.item });
    expect((await all(repo)).find((r) => r.id === row.id)).toEqual(row);
  });

  it("よく使うカテゴリを、使った件数の多い順に返す", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const count = new Map<number, number>();
    for (const r of await all(repo))
      if (r.categoryId !== null) count.set(r.categoryId, (count.get(r.categoryId) ?? 0) + 1);
    const ids = await repo.listFrequentCategories();
    expect(ids).toHaveLength(count.size);
    const counts = ids.map((id) => count.get(id) ?? 0);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
  });
});
