import { readFileSync } from "node:fs";
import { MappedCsvImporter, PRESET_DEFINITIONS } from "@oiko/adapter-mapped-csv";
import { ZaimCsvImporter } from "@oiko/adapter-zaim-csv";
import { importFile } from "@oiko/core";
import { describe, expect, it } from "vitest";
import { importFixture, newRepo } from "./helpers";

const read = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/${name}`, import.meta.url)));
const importers = [new ZaimCsvImporter(), ...PRESET_DEFINITIONS.map((d) => new MappedCsvImporter(d))];

describe("定義ファイル式の取り込み（003）", () => {
  it("カードの明細に、同じお店の過去のカテゴリを補う。再取り込みで増えない", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const first = await importFile(importers, repo, "card.csv", read("mapped/rakuten-card.csv"));
    expect(first).toMatchObject({ sourceLabel: "楽天カード（利用明細 CSV）", newCount: 7, categorized: 6 });
    const rows = await repo.listTransactions({
      accountId: (await repo.listAccounts()).find((a) => a.name === "楽天カード")?.id as number,
      sort: "import-order",
    });
    expect(rows.map((r) => [r.store, r.category, r.subcategory])).toEqual([
      ["スーパーみどり", "食費", "2人の食費"],
      ["スーパーみどり", "食費", "2人の食費"],
      ["AI SERVICE利用国US", "通信", "インターネット関連費"],
      ["カフェそら", "交際費", "はなちゃんの交際費"],
      ["通販サイトA", "日用雑貨", "消耗品"],
      ["ドラッグストアC", null, null],
      ["ヘアサロンあお", "美容・衣服", "たろう美容費"],
    ]);
    const again = await importFile(importers, repo, "card.csv", read("mapped/rakuten-card.csv"));
    expect(again).toMatchObject({ newCount: 0, existingCount: 7, categorized: 0 });
  });

  it("利用者がカテゴリを付けた取引は変えない（取り込み済みには触れない）", async () => {
    const { repo } = await newRepo();
    await importFile(importers, repo, "card.csv", read("mapped/rakuten-card.csv"));
    const before = await repo.listTransactions({});
    await importFixture(repo);
    const after = await repo.listTransactions({
      accountId: (await repo.listAccounts()).find((a) => a.name === "楽天カード")?.id as number,
    });
    expect(after.map((r) => r.categoryId)).toEqual(before.map((r) => r.categoryId));
  });

  it("銀行の CSV で収入と支出が月次集計に入る", async () => {
    const { repo } = await newRepo();
    await importFile(importers, repo, "bank.csv", read("mapped/rakuten-bank.csv"));
    const oct = await repo.monthlySummary("2026-10");
    expect(oct).toMatchObject({ income: 300000, expense: 132000 });
  });

  it("取込形式の定義を保存・上書き・削除できる", async () => {
    const { repo } = await newRepo();
    await repo.saveImportDefinition({ id: "a", name: "A", body: "{}" });
    await repo.saveImportDefinition({ id: "a", name: "A2", body: '{"x":1}' });
    expect(await repo.listImportDefinitions()).toEqual([{ id: "a", name: "A2", body: '{"x":1}' }]);
    await repo.deleteImportDefinition("a");
    expect(await repo.listImportDefinitions()).toEqual([]);
  });
});
