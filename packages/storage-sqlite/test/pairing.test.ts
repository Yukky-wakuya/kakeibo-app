import { readFileSync } from "node:fs";
import { MappedCsvImporter, type MappingDefinition, PRESET_DEFINITIONS } from "@oiko/adapter-mapped-csv";
import { ZaimCsvImporter } from "@oiko/adapter-zaim-csv";
import { importFile, linkDuplicate, linkTransfer, suggestDuplicates, suggestTransfers } from "@oiko/core";
import { describe, expect, it } from "vitest";
import { importFixture, newRepo } from "./helpers";

const read = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/${name}`, import.meta.url)));
const preset = (id: string) => PRESET_DEFINITIONS.find((d) => d.id === id) as MappingDefinition;
// カードの口座名を Zaim と同じにした取込形式
const importers = [
  new ZaimCsvImporter(),
  new MappedCsvImporter({ ...preset("rakuten-card"), account: "たろうのカード" }),
  new MappedCsvImporter(preset("rakuten-bank")),
];

describe("取込元をまたぐ重複（004 US1）", () => {
  it("Zaim とカード CSV の同じ明細を候補にし、確定すると 1 件分だけ数える", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    await importFile(importers, repo, "card.csv", read("mapped/rakuten-card.csv"));
    const found = await suggestDuplicates(repo);
    expect(
      found.map((s) => [s.first.store, s.first.sourceKind, s.second.sourceKind, s.second.amount]),
    ).toEqual([
      ["スーパーみどり", "zaim-csv", "mapped:rakuten-card", 4020],
      ["AI SERVICE利用国US", "zaim-csv", "mapped:rakuten-card", 3610],
    ]);
    const before = (await repo.monthlySummary("2026-11")).expense;
    for (const s of found) await linkDuplicate(repo, { firstId: s.first.id, secondId: s.second.id });
    expect((await repo.monthlySummary("2026-11")).expense).toBe(before - 4020 - 3610);
    expect(await suggestDuplicates(repo)).toEqual([]);
    // カード側を使うように切り替えても合計は同じ（同じ金額のため）、Zaim 側が集計外になる
    const link = (await repo.listLinks("duplicate"))[0];
    await repo.setLinkCountedRole(link?.id as number, "second");
    const rows = await repo.listTransactions({ keyword: "スーパーみどり", sort: "import-order" });
    expect(
      rows.filter((r) => r.link?.kind === "duplicate").map((r) => [r.sourceKind, r.link?.counted]),
    ).toEqual([
      ["zaim-csv", false],
      ["mapped:rakuten-card", true],
    ]);
  });
});

describe("振替（004 US2・US3）", () => {
  it("別口座の同額の支出と収入を振替にすると、収入・支出の両方から外れる", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const found = await suggestTransfers(repo);
    expect(found.map((s) => [s.first.date, s.first.fromAccount, s.second.toAccount, s.first.amount])).toEqual(
      [["2026-10-07", "たろうのカード", "モバイルSuica", 5000]],
    );
    const pair = found[0] as (typeof found)[number];
    await repo.updateTransaction(pair.first.id, { includeInTotals: true });
    await repo.updateTransaction(pair.second.id, { includeInTotals: true });
    const counted = await repo.monthlySummary("2026-10");
    await linkTransfer(repo, { outId: pair.first.id, inId: pair.second.id });
    const after = await repo.monthlySummary("2026-10");
    expect(after.expense).toBe(counted.expense - 5000);
    expect(after.income).toBe(counted.income - 5000);
  });

  it("振替ルールは作成時と取り込み時に適用され、削除で元に戻る", async () => {
    const { repo } = await newRepo();
    const ruleId = await repo.createTransferRule({ storePattern: "カードサービス", accountId: null });
    const imported = await importFile(importers, repo, "bank.csv", read("mapped/rakuten-bank.csv"));
    expect(imported.newCount).toBe(5);
    expect((await repo.monthlySummary("2026-10")).expense).toBe(80000);
    const links = await repo.listLinks("transfer");
    expect(links.map((l) => l.members.length)).toEqual([1]);
    await repo.deleteTransferRule(ruleId);
    expect(await repo.listLinks("transfer")).toEqual([]);
    expect((await repo.monthlySummary("2026-10")).expense).toBe(132000);
  });

  it("口座を指定したルールはその口座にだけ適用される", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    await importFile(importers, repo, "bank.csv", read("mapped/rakuten-bank.csv"));
    const bank = (await repo.listAccounts()).find((a) => a.name === "楽天銀行");
    expect(
      await repo.createTransferRule({ storePattern: "カードサービス", accountId: bank?.id as number }),
    ).toBeGreaterThan(0);
    const linked = await repo.listTransactions({ keyword: "カードサービス" });
    expect(linked.map((r) => [r.fromAccount, r.link?.kind ?? null]).sort()).toEqual([
      ["サンプル銀行 本店 普通 ****001", null],
      ["楽天銀行", "transfer"],
    ]);
  });
});
