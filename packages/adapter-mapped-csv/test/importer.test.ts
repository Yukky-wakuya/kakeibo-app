import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { MappingDefinition } from "../src/definition";
import { validateDefinition } from "../src/definition";
import { MappedCsvImporter } from "../src/importer";
import { PRESET_DEFINITIONS } from "../src/presets";
import { previewCsv } from "../src/preview";

const read = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/${name}`, import.meta.url)));
const preset = (id: string) =>
  new MappedCsvImporter(PRESET_DEFINITIONS.find((d) => d.id === id) as MappingDefinition);

export const customBank: MappingDefinition = {
  id: "sample-bank",
  name: "サンプル銀行",
  account: "サンプル銀行 普通",
  columns: { date: "日付", outflow: "お支払金額", inflow: "お預り金額", store: "摘要" },
};

describe("同梱の定義", () => {
  it("同梱の定義はすべて検証を通る", () => {
    for (const d of PRESET_DEFINITIONS) expect(validateDefinition(d)).toEqual([]);
  });

  it("楽天カード: 支出・返金・家族の利用者・同じ内容の行", async () => {
    const importer = preset("rakuten-card");
    const bytes = read("mapped/rakuten-card.csv");
    expect(importer.canParse(bytes)).toBe(true);
    expect(preset("rakuten-bank").canParse(bytes)).toBe(false);
    const { entries, errors } = await importer.parse(bytes);
    expect(errors).toEqual([]);
    expect(entries.map((e) => [e.date, e.kind, e.amount, e.store, e.memo, e.occurrence])).toEqual([
      ["2026-11-01", "payment", 4020, "スーパーみどり", "", 1],
      ["2026-11-01", "payment", 4020, "スーパーみどり", "", 2],
      ["2026-11-02", "payment", 3610, "AI SERVICE利用国US", "", 1],
      ["2026-11-03", "payment", 980, "カフェそら", "利用者: 家族", 1],
      ["2026-11-05", "payment", 1599, "通販サイトA", "", 1],
      ["2026-11-08", "payment", -550, "ドラッグストアC", "", 1],
      ["2026-11-10", "payment", 5500, "ヘアサロンあお", "", 1],
    ]);
    expect(entries.every((e) => e.fromAccount === "楽天カード" && e.toAccount === null)).toBe(true);
    expect(entries[0]?.payload).toHaveLength(10);
  });

  it("楽天銀行（Shift_JIS）: 入金は収入、出金は支出", async () => {
    const importer = preset("rakuten-bank");
    const bytes = read("mapped/rakuten-bank.csv");
    expect(importer.canParse(bytes)).toBe(true);
    const { entries, errors } = await importer.parse(bytes);
    expect(errors).toEqual([]);
    expect(entries.map((e) => [e.date, e.kind, e.amount, e.fromAccount, e.toAccount, e.store])).toEqual([
      ["2026-10-25", "income", 300000, null, "楽天銀行", "給与 サンプル商事"],
      ["2026-10-27", "payment", 52000, "楽天銀行", null, "ラクテンカードサービス"],
      ["2026-10-27", "payment", 80000, "楽天銀行", null, "振込 サンプル不動産"],
      ["2026-11-01", "payment", 20000, "楽天銀行", null, "ATM出金"],
      ["2026-11-10", "income", 200000, null, "楽天銀行", "賞与 サンプル商事"],
    ]);
  });
});

describe("利用者が作る定義", () => {
  it("説明行を読み飛ばし、出金・入金の 2 列と合計行を扱う", async () => {
    const importer = new MappedCsvImporter(customBank);
    const bytes = read("mapped/custom-bank.csv");
    expect(importer.canParse(bytes)).toBe(true);
    expect(importer.canParse(read("mapped/rakuten-card.csv"))).toBe(false);
    const { entries, errors } = await importer.parse(bytes);
    expect(errors).toEqual([]);
    expect(entries.map((e) => [e.date, e.kind, e.amount, e.store])).toEqual([
      ["2026-10-01", "income", 300000, "給与"],
      ["2026-10-06", "payment", 20000, "ATM"],
      ["2026-10-27", "payment", 52000, "カードサービス"],
    ]);
    expect(importer.sourceKind).toBe("mapped:sample-bank");
  });

  it("確定状態など同一性に使わない列が変わっても同じ明細とみなす", async () => {
    const importer = preset("rakuten-card");
    const text = new TextDecoder().decode(read("mapped/rakuten-card.csv"));
    const a = await importer.parse(new TextEncoder().encode(text));
    const b = await importer.parse(new TextEncoder().encode(text.replaceAll(',"*"', ',""')));
    expect(b.entries.map((e) => e.contentKey)).toEqual(a.entries.map((e) => e.contentKey));
  });

  it("解釈できない行は行番号付きのエラーになる", async () => {
    const csv =
      "日付,摘要,お支払金額,お預り金額\n2026/13/1,A,100,\n2026/1/2,B,abc,\n2026/1/3,C,100,200\n2026/1/4,D,,\n";
    const { entries, errors } = await new MappedCsvImporter(customBank).parse(new TextEncoder().encode(csv));
    expect(entries).toEqual([]);
    expect(errors.map((e) => e.line)).toEqual([2, 3, 4, 5]);
  });

  it("定義の検証", () => {
    expect(validateDefinition({ ...customBank, id: "Bad ID" })).toHaveLength(1);
    expect(
      validateDefinition({ ...customBank, columns: { date: "日付", amount: "金額", outflow: "出金" } }),
    ).toHaveLength(1);
    expect(validateDefinition({ ...customBank, columns: { date: "日付", amount: "/[/" } })).toHaveLength(1);
  });

  it("プレビューは見出し行の候補を示す", () => {
    const p = previewCsv(read("mapped/custom-bank.csv"));
    expect(p.encoding).toBe("shift_jis");
    expect(p.rows[p.headerIndex]).toEqual(["日付", "摘要", "お支払金額", "お預り金額", "差引残高"]);
  });
});
