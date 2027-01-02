import { createLedgerRepository } from "@oiko/storage-sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NodeSqliteDriver } from "../../../../packages/storage-sqlite/src/nodeDriver";
import { AI_PROVIDER, aiClient, aiSettings } from "./ai";

const env = vi.hoisted(() => ({ status: "ready", asked: 0, keyReads: 0, test: false }));
vi.mock("../platform/claudeCode", () => ({
  claudePlanStatus: async () => env.status,
  claudePlanAsk: async () => {
    env.asked++;
    throw "ログインしていません";
  },
}));
vi.mock("../platform/secrets", () => ({
  claudeApiKey: async () => {
    env.keyReads++;
    return "test-key";
  },
}));
vi.mock("../services", () => ({ isTestDatabase: () => env.test }));

async function newRepo() {
  const repo = createLedgerRepository(new NodeSqliteDriver());
  await repo.migrate();
  return repo;
}

describe("AI の使い方（014 US1）", () => {
  beforeEach(() => Object.assign(env, { status: "ready", asked: 0, keyReads: 0, test: false }));

  it("既定は契約の枠で、失敗しても登録済みの API キーには触れない", async () => {
    const repo = await newRepo();
    expect((await aiSettings(repo)).provider).toBe("plan");
    const client = await aiClient(repo);
    await expect(client?.ask({ system: "", content: "", effort: "low" })).rejects.toBe(
      "ログインしていません",
    );
    env.status = "missing";
    expect(await aiClient(repo)).toBeNull();
    expect(env).toMatchObject({ asked: 1, keyReads: 0 });
  });

  it("API を選んだときだけキーを使う", async () => {
    const repo = await newRepo();
    await repo.setSetting(AI_PROVIDER, "api");
    expect(await aiClient(repo)).not.toBeNull();
    expect(env.keyReads).toBe(1);
  });

  it("テスト用の DB では AI を使わない", async () => {
    env.test = true;
    expect(await aiClient(await newRepo())).toBeNull();
  });
});
