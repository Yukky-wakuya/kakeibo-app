import { ZaimCsvExporter } from "@oiko/adapter-zaim-csv";
import { linkOverlap, type NewReconcileRule, suggestOverlaps } from "@oiko/core";
import { describe, expect, it } from "vitest";
import type { SqliteLedgerRepository } from "../src/repository";
import { fixtureBytes, importFixture, newRepo } from "./helpers";

async function setup() {
  const { repo } = await newRepo();
  await importFixture(repo, "overlap.csv");
  const accounts = new Map((await repo.listAccounts()).map((a) => [a.name, a.id]));
  const ruleOf = (detail: string, pattern: string): NewReconcileRule => ({
    name: `${detail} とカード`,
    detailAccountId: accounts.get(detail) as number,
    chargeAccountId: accounts.get("たろうのカード") as number,
    chargeStorePattern: pattern,
    windowDays: 7,
    prefer: "detail",
  });
  const ruleA = await repo.createReconcileRule(ruleOf("通販サイトA", "通販サイトA"));
  const ruleB = await repo.createReconcileRule(ruleOf("通販モールB", "通販モールB"));
  const rules = await repo.listReconcileRules();
  return {
    repo,
    ruleA: rules.find((r) => r.id === ruleA) as NonNullable<(typeof rules)[number]>,
    ruleB: rules.find((r) => r.id === ruleB) as NonNullable<(typeof rules)[number]>,
  };
}

async function confirmAll(repo: SqliteLedgerRepository, rule: Awaited<ReturnType<typeof setup>>["ruleA"]) {
  for (const s of await suggestOverlaps(repo, rule)) {
    await linkOverlap(repo, {
      chargeIds: [s.charge.id],
      detailIds: s.details.map((d) => d.id),
      prefer: rule.prefer,
      ruleId: rule.id,
    });
  }
}

const summary = async (repo: SqliteLedgerRepository, month: string) => repo.monthlySummary(month);

describe("重なりの照合（002）", () => {
  it("金額の合計が一致する組み合わせを候補として示す", async () => {
    const { repo, ruleA, ruleB } = await setup();
    const a = await suggestOverlaps(repo, ruleA);
    expect(
      a.map((s) => [s.charge.date, s.charge.amount, s.details.map((d) => d.amount), s.ambiguous]),
    ).toEqual([
      ["2026-10-11", 1599, [1599], false],
      ["2026-10-13", 481, [544, 544, -607], false],
      ["2026-10-14", 3130, [3158, -28], false],
      ["2026-11-07", 990, [990], true],
      ["2026-11-21", 1681, [1200, 481], false],
    ]);
    const b = await suggestOverlaps(repo, ruleB);
    expect(b.map((s) => [s.charge.amount, s.details.map((d) => d.store)])).toEqual([
      [14500, ["サンプル県サンプル町"]],
    ]);
  });

  it("確定した組は候補に出ず、使わない側が集計から外れる", async () => {
    const { repo, ruleA } = await setup();
    const octBefore = await summary(repo, "2026-10");
    const novBefore = await summary(repo, "2026-11");
    await confirmAll(repo, ruleA);
    expect(await suggestOverlaps(repo, ruleA)).toEqual([]);
    // 集計に含めていた請求（10/13 481、11/07 990、11/21 1681）だけが外れる
    expect((await summary(repo, "2026-10")).expense).toBe(octBefore.expense - 481);
    expect((await summary(repo, "2026-11")).expense).toBe(novBefore.expense - 990 - 1681);
    expect(await repo.listLinks("overlap")).toHaveLength(5);
  });

  it("優先を請求に切り替えると明細が外れ、解除すると元に戻る", async () => {
    const { repo, ruleA } = await setup();
    const before = await summary(repo, "2026-10");
    const beauty = (s: typeof before) => s.expenseByCategory.find((c) => c.key === "美容・衣服")?.amount ?? 0;
    await confirmAll(repo, ruleA);
    const link = (await repo.listLinks()).find((l) =>
      l.members.some((m) => m.role === "charge"),
    ) as NonNullable<Awaited<ReturnType<typeof repo.listLinks>>[number]>;
    // 10/11 の組: 請求 1599 は利用者が「集計に含めない」にしている
    await repo.setLinkCountedRole(link.id, "charge");
    const switched = await summary(repo, "2026-10");
    expect(beauty(switched)).toBe(beauty(before) - 1599);
    await repo.deleteLink(link.id);
    expect(beauty(await summary(repo, "2026-10"))).toBe(beauty(before));
  });

  it("別の組に属する取引は新しい組に入れられない", async () => {
    const { repo, ruleA } = await setup();
    const [first] = await suggestOverlaps(repo, ruleA);
    if (!first) throw new Error("候補がありません");
    await linkOverlap(repo, {
      chargeIds: [first.charge.id],
      detailIds: [first.details[0]?.id as number],
      prefer: "detail",
    });
    const other = (await repo.listTransactions({ keyword: "スーパーみどり" }))[0]?.id as number;
    await expect(
      linkOverlap(repo, { chargeIds: [first.charge.id], detailIds: [other], prefer: "detail" }),
    ).rejects.toThrow(/別の組/);
  });

  it("金額が一致しない重なりも手動で結びつけられる", async () => {
    const { repo } = await setup();
    const rows = await repo.listTransactions({ keyword: "ドラッグストアC", sort: "import-order" });
    const charges = rows.filter((r) => r.fromAccount === "たろうのカード").map((r) => r.id);
    const details = rows.filter((r) => r.fromAccount === "通販モールB").map((r) => r.id);
    const before = await summary(repo, "2026-10");
    await linkOverlap(repo, { chargeIds: charges, detailIds: details, prefer: "detail" });
    expect((await summary(repo, "2026-10")).expense).toBe(before.expense - 2139 - 2650);
  });

  it("一覧に組の情報が付き、書き出しでは外れた側が「集計に含めない」になる", async () => {
    const { repo, ruleA } = await setup();
    await confirmAll(repo, ruleA);
    const rows = await repo.listTransactions({ sort: "import-order" });
    const charge = rows.find((r) => r.date === "2026-10-13");
    expect(charge?.link).toMatchObject({ kind: "overlap", role: "charge", counted: false });
    expect(rows.find((r) => r.date === "2026-10-12")?.link).toMatchObject({ role: "detail", counted: true });
    const out = new TextDecoder().decode(new ZaimCsvExporter().export(rows));
    const original = new TextDecoder().decode(fixtureBytes("overlap.csv"));
    const changed = out.split("\n").filter((line, i) => line !== original.split("\n")[i]);
    expect(changed.map((l) => l.slice(0, 10)).sort()).toEqual(["2026-10-13", "2026-11-07", "2026-11-21"]);
    expect(changed.every((l) => l.endsWith(",集計に含めない"))).toBe(true);
  });

  it("ルールを削除しても組は残る", async () => {
    const { repo, ruleA } = await setup();
    await confirmAll(repo, ruleA);
    await repo.deleteReconcileRule(ruleA.id);
    const links = await repo.listLinks();
    expect(links).toHaveLength(5);
    expect(links.every((l) => l.ruleId === null)).toBe(true);
  });

  it("ルールの入力を検証する", async () => {
    const { repo, ruleA } = await setup();
    await expect(
      repo.createReconcileRule({ ...ruleA, chargeAccountId: ruleA.detailAccountId }),
    ).rejects.toThrow(/別の口座/);
    await expect(repo.createReconcileRule({ ...ruleA, windowDays: -1 })).rejects.toThrow(/許容日数/);
  });
});
