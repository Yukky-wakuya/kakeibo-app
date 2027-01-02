import { addDays, type NormalizedEntry, previousWeek } from "@oiko/core";
import { createLedgerRepository } from "@oiko/storage-sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NodeSqliteDriver } from "../../../../packages/storage-sqlite/src/nodeDriver";
import { localDate } from "../format";
import { reportDue, reportKey } from "./report";

const env = vi.hoisted(() => ({ posts: [] as string[], fail: false, syncing: false, saved: true }));
vi.mock("../platform/secrets", () => ({
  claudeApiKey: async () => null,
  hasSecret: async () => env.saved,
  slackPost: async (json: string) => {
    if (env.fail) throw "Slack に接続できませんでした";
    env.posts.push(json);
  },
}));
vi.mock("../platform/claudeCode", () => ({ claudePlanStatus: async () => "missing" }));
vi.mock("../services", () => ({ isTestDatabase: () => false }));
vi.mock("./sync", () => ({ isSyncing: () => env.syncing }));

const week = previousWeek(localDate());

async function repoWith(date: string | null) {
  const repo = createLedgerRepository(new NodeSqliteDriver());
  await repo.migrate();
  const entry: NormalizedEntry = {
    contentKey: "a",
    occurrence: 1,
    payload: [],
    line: 1,
    kind: "payment",
    date: date ?? "",
    amount: 1500,
    fromAccount: "カード",
    toAccount: null,
    categoryKind: null,
    category: null,
    subcategory: null,
    item: "",
    memo: "",
    store: "スーパーみどり",
    currency: "JPY",
    originalAmount: 0,
    includeInTotals: true,
  };
  if (date)
    await repo.importEntries({
      sourceKind: "test",
      sourceLabel: "テスト",
      fileName: "t.csv",
      entries: [entry],
      errorCount: 0,
    });
  return repo;
}

describe("週間レポートの自動送信（012 US1）", () => {
  beforeEach(() => Object.assign(env, { posts: [], fail: false, syncing: false, saved: true }));

  it("前の週の記録があれば 1 度だけ送り、AI の用意がなくても数字は送る", async () => {
    const repo = await repoWith(week.to);
    expect(await reportDue(repo)).toBe(true);
    await repo.setSetting(reportKey.lastAttempt, "");
    expect(await reportDue(repo)).toBe(false);
    expect(env.posts).toHaveLength(1);
    expect(env.posts[0]).toContain("支出 ¥1,500");
    expect(await repo.getSetting(reportKey.week)).toBe(week.from);
  });

  it("失敗したら理由を残し、同じ日には繰り返さず、次の日にやり直す", async () => {
    const repo = await repoWith(week.from);
    env.fail = true;
    expect(await reportDue(repo)).toBe(true);
    expect(await repo.getSetting(reportKey.problem)).toBe("Slack に接続できませんでした");
    env.fail = false;
    expect(await reportDue(repo)).toBe(false);
    await repo.setSetting(reportKey.lastAttempt, addDays(localDate(), -1));
    expect(await reportDue(repo)).toBe(true);
    expect(env.posts).toHaveLength(1);
    expect(await repo.getSetting(reportKey.problem)).toBe("");
  });

  it("前の週の記録がない・止めている・送り先がない・自動取得の途中なら送らない", async () => {
    expect(await reportDue(await repoWith(null))).toBe(false);
    expect(await reportDue(await repoWith(addDays(week.to, 1)))).toBe(false);
    const repo = await repoWith(week.to);
    env.saved = false;
    expect(await reportDue(repo)).toBe(false);
    env.saved = true;
    env.syncing = true;
    expect(await reportDue(repo)).toBe(false);
    env.syncing = false;
    await repo.setSetting(reportKey.auto, "off");
    expect(await reportDue(repo)).toBe(false);
    expect(env.posts).toHaveLength(0);
  });
});
