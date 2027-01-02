import { type LedgerRepository, type LedgerRow, planLink, suggestPartners } from "@oiko/core";
import { describe, expect, it } from "vitest";
import { importFixture, newRepo } from "./helpers";

async function setup() {
  const { repo } = await newRepo();
  await importFixture(repo, "overlap.csv");
  const charges = (await repo.listTransactions({ sort: "import-order" })).filter(
    (r) => r.fromAccount === "たろうのカード" && /通販/.test(r.store),
  );
  return { repo, charge: (amount: number) => charges.find((r) => r.amount === amount) as LedgerRow };
}

/** 請求 1 件を選び、候補の明細と結びつける */
async function linkSuggested(repo: LedgerRepository, charge: LedgerRow) {
  const [s] = (await suggestPartners(repo, charge)).filter((x) => x.kind === "overlap");
  if (!s) throw new Error("候補がありません");
  return repo.createLink(planLink([charge, ...s.partners], { kind: "overlap", mainId: charge.id }));
}

const summary = (repo: LedgerRepository, month: string) => repo.monthlySummary(month);

describe("重なりの照合（002・015）", () => {
  it("請求を 1 件選ぶと、金額の合計が一致する明細を候補として示す", async () => {
    const { repo, charge } = await setup();
    const details = async (amount: number) =>
      (await suggestPartners(repo, charge(amount)))
        .filter((s) => s.kind === "overlap")
        .map((s) => [s.partners.map((d) => d.amount), s.ambiguous]);
    expect(await details(1599)).toEqual([[[1599], false]]);
    expect(await details(481)).toContainEqual([[544, 544, -607], false]);
    expect(await details(3130)).toEqual([[[3158, -28], false]]);
    expect(await details(990)).toEqual([[[990], true]]);
  });

  it("結びつけると使わない側が集計から外れ、切り替え・解除ができる", async () => {
    const { repo, charge } = await setup();
    const before = await summary(repo, "2026-10");
    const beauty = (s: typeof before) => s.expenseByCategory.find((c) => c.key === "美容・衣服")?.amount ?? 0;
    await linkSuggested(repo, charge(481));
    expect((await summary(repo, "2026-10")).expense).toBe(before.expense - 481);
    // 10/11 の組: 請求 1599 は利用者が「集計に含めない」にしている
    const id = await linkSuggested(repo, charge(1599));
    await repo.setLinkCountedRole(id, "charge");
    expect(beauty(await summary(repo, "2026-10"))).toBe(beauty(before) - 1599);
    await repo.deleteLink(id);
    expect(beauty(await summary(repo, "2026-10"))).toBe(beauty(before));
  });

  it("別の組に属する取引は新しい組に入れられない", async () => {
    const { repo, charge } = await setup();
    const stale = charge(1599);
    await linkSuggested(repo, stale);
    const other = (await repo.listTransactions({ keyword: "スーパーみどり" }))[0] as LedgerRow;
    // 選んだ後にほかの操作で組に入っていた場合は、保存するときに断る
    await expect(
      repo.createLink(planLink([stale, other], { kind: "overlap", mainId: stale.id })),
    ).rejects.toThrow(/別の組/);
  });

  it("金額が一致しない重なりも結びつけられる", async () => {
    const { repo } = await setup();
    const rows = await repo.listTransactions({ keyword: "ドラッグストアC", sort: "import-order" });
    const charge = rows.find((r) => r.fromAccount === "たろうのカード") as LedgerRow;
    const details = rows.filter((r) => r.fromAccount === "通販モールB");
    const before = await summary(repo, "2026-10");
    await repo.createLink(planLink([charge, ...details], { kind: "overlap", mainId: charge.id }));
    expect((await summary(repo, "2026-10")).expense).toBe(before.expense - charge.amount);
  });

  it("一覧に組の情報が付き、外れた側は集計に数えない", async () => {
    const { repo, charge } = await setup();
    await linkSuggested(repo, charge(481));
    const rows = await repo.listTransactions({ linked: true, sort: "import-order" });
    expect(rows).toHaveLength(4);
    expect(rows.find((r) => r.amount === 481)?.link).toMatchObject({
      kind: "overlap",
      role: "charge",
      counted: false,
    });
    expect(rows.filter((r) => r.link?.counted)).toHaveLength(3);
  });
});
