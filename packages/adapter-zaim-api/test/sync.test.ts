import { readFileSync } from "node:fs";
import { MappedCsvImporter, type MappingDefinition, PRESET_DEFINITIONS } from "@oiko/adapter-mapped-csv";
import { importFile } from "@oiko/core";
import { SqliteLedgerRepository } from "@oiko/storage-sqlite";
import { NodeSqliteDriver } from "@oiko/storage-sqlite/node-driver";
import { describe, expect, it } from "vitest";
import { extractVerifier, ZaimApiClient } from "../src/client";
import { planPush } from "../src/push";
import { pullFromZaim, pushCandidates, pushToZaim } from "../src/sync";
import type { ZaimMoney } from "../src/types";
import { fakeZaim, masters, sampleMoney } from "./fakeZaim";

const keys = { consumerKey: "ck", consumerSecret: "cs" };

async function newRepo() {
  const repo = new SqliteLedgerRepository(new NodeSqliteDriver());
  await repo.migrate();
  return repo;
}

describe("Zaim API: 接続", () => {
  it("リクエストトークン → 許可 URL → アクセストークン → 利用者の確認", async () => {
    const server = fakeZaim([]);
    const client = new ZaimApiClient(server.http, keys);
    const request = await client.requestToken("oob");
    expect(request).toEqual({ token: "rt", tokenSecret: "rs" });
    expect(client.authorizeUrl(request.token)).toBe("https://auth.zaim.net/users/auth?oauth_token=rt");
    const verifier = extractVerifier("https://example.com/callback?oauth_token=rt&oauth_verifier=v123");
    const access = await client.accessToken(request, verifier as string);
    expect(access).toEqual({ token: "at", tokenSecret: "as" });
    const authed = new ZaimApiClient(server.http, { ...keys, ...access });
    expect(await authed.verifyUser()).toEqual({ name: "たろう" });
    expect(server.requests[0]?.headers.Authorization).toContain('oauth_callback="oob"');
  });

  it("verifier は URL からでもそのままでも受け取れる", () => {
    expect(extractVerifier("v123")).toBe("v123");
    expect(extractVerifier("http://x/?a=1&oauth_verifier=abc%2D1#top")).toBe("abc-1");
    expect(extractVerifier("こんにちは")).toBeNull();
  });

  it("認証に失敗したら日本語のエラーにする", async () => {
    const client = new ZaimApiClient(fakeZaim([]).http, { ...keys, token: "wrong", tokenSecret: "x" });
    await expect(client.verifyUser()).rejects.toThrow(/接続し直して/);
  });
});

describe("Zaim API: 取り込み", () => {
  it("ページ送りですべて取り込み、再取り込みで増えない。削除済みは除く", async () => {
    const deleted = { ...(sampleMoney(1, 500)[0] as ZaimMoney), active: -1 };
    const money: ZaimMoney[] = [...sampleMoney(130), deleted];
    const server = fakeZaim(money);
    const client = new ZaimApiClient(server.http, { ...keys, token: "at", tokenSecret: "as" });
    const repo = await newRepo();
    const range = { startDate: "2026-11-01", endDate: "2026-11-30" };
    const first = await pullFromZaim(client, repo, range);
    expect(first).toMatchObject({ sourceLabel: "Zaim（API）", newCount: 130, existingCount: 0 });
    expect(server.requests.filter((r) => r.url.includes("/home/money?")).length).toBe(2);
    const again = await pullFromZaim(client, repo, range);
    expect(again).toMatchObject({ newCount: 0, existingCount: 130 });
    const [row] = await repo.listTransactions({ keyword: "品目0" });
    expect(row).toMatchObject({
      category: "食費",
      subcategory: "食料品",
      fromAccount: "楽天カード",
      store: "スーパーみどり",
    });
  });
});

describe("Zaim API: 書き戻し", () => {
  it("対応付けできるものだけを書き込み、書き戻し済みは候補にも取り込みにも出ない", async () => {
    const server = fakeZaim([]);
    const client = new ZaimApiClient(server.http, { ...keys, token: "at", tokenSecret: "as" });
    const repo = await newRepo();
    const card = PRESET_DEFINITIONS.find((d) => d.id === "rakuten-card") as MappingDefinition;
    const bytes = new Uint8Array(
      readFileSync(new URL("../../../fixtures/mapped/rakuten-card.csv", import.meta.url)),
    );
    await importFile([new MappedCsvImporter(card)], repo, "card.csv", bytes);
    // 2 件に Zaim にあるカテゴリを付ける
    const food = await repo.createCategory({ kind: "expense", parentId: null, name: "食費" });
    const sub = await repo.createCategory({ kind: "expense", parentId: food, name: "2人の食費" });
    const rows = await repo.listTransactions({ keyword: "スーパーみどり" });
    for (const r of rows) await repo.updateTransaction(r.id, { categoryId: sub });

    const candidates = await pushCandidates(repo, { from: "2026-11-01", to: "2026-11-30" });
    expect(candidates).toHaveLength(7);
    const plans = planPush(candidates, await client.masters());
    expect(plans.filter((p) => p.params).map((p) => p.row.store)).toEqual([
      "スーパーみどり",
      "スーパーみどり",
    ]);
    expect(plans.find((p) => p.row.amount === -550)?.problem).toBe("カテゴリがありません");

    const outcome = await pushToZaim(client, repo, plans);
    expect(outcome).toEqual({ pushed: 2, error: null });
    expect(
      server.money.map((m) => [m.category_id, m.genre_id, m.from_account_id, m.amount, m.place]),
    ).toEqual([
      [101, 10102, 2, 4020, "スーパーみどり"],
      [101, 10102, 2, 4020, "スーパーみどり"],
    ]);
    expect(await pushCandidates(repo, { from: "2026-11-01", to: "2026-11-30" })).toHaveLength(5);
    const pulled = await pullFromZaim(client, repo, { startDate: "2026-11-01", endDate: "2026-11-30" });
    expect(pulled.newCount).toBe(0);
  });

  it("途中で失敗したら止め、成功分だけ記録する", async () => {
    const server = fakeZaim([]);
    const client = new ZaimApiClient(server.http, { ...keys, token: "at", tokenSecret: "as" });
    const repo = await newRepo();
    const card = PRESET_DEFINITIONS.find((d) => d.id === "rakuten-card") as MappingDefinition;
    const bytes = new Uint8Array(
      readFileSync(new URL("../../../fixtures/mapped/rakuten-card.csv", import.meta.url)),
    );
    await importFile([new MappedCsvImporter(card)], repo, "card.csv", bytes);
    const rows = (await repo.listTransactions({ sort: "import-order" })).slice(0, 3);
    const plans = planPush(
      rows.map((r, i) => ({
        ...r,
        category: "食費",
        subcategory: "食料品",
        store: i === 1 ? "FAIL" : r.store,
      })),
      masters,
    );
    const outcome = await pushToZaim(client, repo, plans);
    expect(outcome.pushed).toBe(1);
    expect(outcome.error).toMatch(/HTTP 400/);
    expect((await repo.listSyncLinks("zaim")).map((l) => l.transactionId)).toEqual([rows[0]?.id]);
  });
});

describe("Zaim API: エラーの表示", () => {
  it("コンシューマキーが違うときはキーの確認を促す", async () => {
    const http = async () => ({ status: 401, body: '{"message":"Consumer is not found"}' });
    await expect(new ZaimApiClient(http, keys).requestToken("oob")).rejects.toThrow(/コンシューマキー/);
  });
});
