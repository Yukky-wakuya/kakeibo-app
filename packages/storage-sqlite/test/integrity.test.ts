import type { NormalizedEntry } from "@oiko/core";
import { describe, expect, it } from "vitest";
import type { SqlDriver } from "../src";
import { NodeSqliteDriver } from "../src/nodeDriver";
import { createLedgerRepository } from "../src/repository";
import { importFixture, newRepo } from "./helpers";

/** 条件に合う SQL の 1 回目だけ失敗するドライバー（途中でアプリが落ちた状態を作る） */
class FailOnce implements SqlDriver {
  private failed = false;
  constructor(
    private readonly inner: SqlDriver,
    private readonly match: RegExp,
  ) {}
  private check(sql: string) {
    if (this.failed || !this.match.test(sql)) return;
    this.failed = true;
    throw new Error("途中で止まった");
  }
  async execute(sql: string, params?: Parameters<SqlDriver["execute"]>[1]) {
    this.check(sql);
    return this.inner.execute(sql, params);
  }
  async transaction(sql: string) {
    return this.inner.transaction(sql);
  }
  async select<T>(sql: string, params?: Parameters<SqlDriver["select"]>[1]) {
    return this.inner.select<T>(sql, params);
  }
}

const bank = (store: string, contentKey: string): NormalizedEntry => ({
  contentKey,
  occurrence: 1,
  payload: [],
  line: 1,
  kind: "payment",
  date: "2026-12-01",
  amount: 1000,
  fromAccount: "銀行",
  toAccount: null,
  categoryKind: "expense",
  category: null,
  subcategory: null,
  item: "",
  memo: "",
  store,
  currency: "JPY",
  originalAmount: 1000,
  includeInTotals: true,
});

describe("途中で止まっても記録を失わない（013）", () => {
  it("取り込みが生明細の保存の後で止まっても、もう一度取り込めば取引になる", async () => {
    const { driver } = await newRepo();
    const broken = createLedgerRepository(new FailOnce(driver, /INSERT INTO transactions/));
    await expect(importFixture(broken)).rejects.toThrow("途中で止まった");
    const repo = createLedgerRepository(driver);
    expect((await importFixture(repo)).newCount).toBe(25);
    expect(await repo.countTransactions({})).toBe(25);
    expect((await importFixture(repo)).newCount).toBe(0);
  });
});

describe("スキーマの変更（013）", () => {
  it("途中の文が失敗したら、その変更をすべて取り消す", async () => {
    const driver = new NodeSqliteDriver();
    await expect(driver.transaction("CREATE TABLE a (x); INSERT INTO missing VALUES (1)")).rejects.toThrow();
    expect(await driver.select("SELECT name FROM sqlite_master")).toEqual([]);
    await driver.transaction("CREATE TABLE a (x)");
  });
});

describe("未分類の取引（013）", () => {
  it("未分類でも付けられるカテゴリの種類が分かり、未分類だけに絞り込める", async () => {
    const { repo } = await newRepo();
    await repo.importEntries({
      sourceKind: "t",
      sourceLabel: "t",
      fileName: "t",
      errorCount: 0,
      entries: [bank("本屋", "a"), { ...bank("食堂", "b"), category: "食費" }],
    });
    const none = await repo.listTransactions({ categoryId: "none" });
    expect(none.map((r) => [r.store, r.categoryKind])).toEqual([["本屋", "expense"]]);
    expect(await repo.countTransactions({ categoryId: "none" })).toBe(1);
  });
});

describe("振替ルール（013）", () => {
  it("半角カナ・全角半角の違いを吸収し、ルールごとの件数を数える", async () => {
    const { repo } = await newRepo();
    await repo.importEntries({
      sourceKind: "t",
      sourceLabel: "t",
      fileName: "t",
      errorCount: 0,
      entries: [
        bank("ﾗｸﾃﾝｶ-ﾄﾞｻ-ﾋﾞｽ", "a"),
        bank("ﾗｸﾃﾝｶｰﾄﾞｻｰﾋﾞｽ", "b"),
        bank("カードサービス", "c"),
        bank("本屋", "d"),
      ],
    });
    await repo.createTransferRule({ storePattern: "カードサービス", accountId: null });
    expect((await repo.monthlySummary("2026-12")).expense).toBe(1000);
    expect(await repo.listTransferRules()).toMatchObject([{ applied: 3 }]);
  });
});
