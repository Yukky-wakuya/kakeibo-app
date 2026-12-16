import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ZaimCsvImporter } from "../src/importer";
import { hasRealCsv, readFixture, realCsvUrl } from "./helpers";

const importer = new ZaimCsvImporter();

describe("ZaimCsvImporter", () => {
  it("Zaim のヘッダーを持つファイルだけを受け付ける", () => {
    expect(importer.canParse(readFixture("sample-utf8.csv"))).toBe(true);
    expect(importer.canParse(readFixture("sample-sjis.csv"))).toBe(true);
    expect(importer.canParse(new TextEncoder().encode("date,amount\n2026-01-01,100\n"))).toBe(false);
  });

  it("大きなファイルでも先頭の判定で文字コードを誤らない", () => {
    const header = new TextDecoder().decode(readFixture("sample-utf8.csv")).split("\n")[0];
    const body =
      "2026-10-01,payment,食費,外食,財布,-,,,あいうえおかきくけこ,JPY,0,1,0,0,1,常に集計に含める\n".repeat(
        500,
      );
    expect(importer.canParse(new TextEncoder().encode(`${header}\r\n${body}`))).toBe(true);
  });

  it("サンプルの全行を正規化する（ゴールデン）", async () => {
    const { entries, errors } = await importer.parse(readFixture("sample-utf8.csv"));
    expect(errors).toEqual([]);
    expect(entries).toHaveLength(25);
    expect(entries[0]).toMatchObject({
      kind: "income",
      date: "2026-10-01",
      amount: 300000,
      fromAccount: null,
      toAccount: "サンプル銀行 本店 普通 ****001",
      categoryKind: "income",
      category: "給与所得",
      subcategory: null,
      includeInTotals: true,
      occurrence: 1,
    });
    // 同一内容の 2 行は別の出現順を持つ
    expect(entries[1]?.contentKey).toBe(entries[2]?.contentKey);
    expect([entries[1]?.occurrence, entries[2]?.occurrence]).toEqual([1, 2]);
    // マイナス・0 円・引用符・改行を含む値
    expect(entries.find((e) => e.item === "ポイント利用")?.amount).toBe(-607);
    expect(entries.find((e) => e.item.startsWith("ティーバッグ"))?.amount).toBe(0);
    expect(entries.find((e) => e.item.includes("ふるさと納税"))?.item).toBe(
      '【ふるさと納税】"ランキング1位!" 果物 2kg',
    );
    expect(entries.find((e) => e.memo.startsWith("パン屋"))?.memo).toBe("パン屋\n2個");
    // 振替・残高調整・集計除外
    expect(entries.find((e) => e.kind === "transfer")).toMatchObject({
      amount: 20000,
      fromAccount: "サンプル銀行 本店 普通 ****001",
      toAccount: "財布",
      category: null,
    });
    expect(entries.filter((e) => e.kind === "balance").map((e) => e.amount)).toEqual([481, 15400]);
    expect(entries.filter((e) => !e.includeInTotals)).toHaveLength(4);
    // 財布払いのお店 "-" は空文字
    expect(entries.find((e) => e.fromAccount === "財布")?.store).toBe("");
  });

  it("Shift_JIS 版も UTF-8 版と同じ結果になる", async () => {
    const utf8 = await importer.parse(readFixture("sample-utf8.csv"));
    const sjis = await importer.parse(readFixture("sample-sjis.csv"));
    expect(sjis).toEqual(utf8);
  });

  it("不正な行だけをエラーにし、ほかの行は取り込む", async () => {
    const header = readFileSync(
      new URL("../../../fixtures/zaim/sample-utf8.csv", import.meta.url),
      "utf8",
    ).split("\n")[0];
    const text = [
      header,
      "2026/10/01,payment,食費,-,財布,-,,,,JPY,0,100,0,0,100,常に集計に含める",
      "2026-10-01,refund,食費,-,財布,-,,,,JPY,0,100,0,0,100,常に集計に含める",
      "2026-10-01,payment,食費,-,財布,-,,,,JPY,0,1.5,0,0,100,常に集計に含める",
      "2026-10-01,payment,食費",
      "2026-10-02,payment,食費,-,財布,-,,,,JPY,0,100,0,0,100,常に集計に含める",
    ].join("\n");
    const { entries, errors } = await importer.parse(new TextEncoder().encode(text));
    expect(entries).toHaveLength(1);
    expect(errors.map((e) => e.line)).toEqual([2, 3, 4, 5]);
  });

  it.skipIf(!hasRealCsv)("利用者の実データをエラーなく取り込める（ローカルのみ）", async () => {
    const bytes = new Uint8Array(readFileSync(realCsvUrl));
    const { entries, errors } = await importer.parse(bytes);
    expect(errors).toEqual([]);
    expect(entries.length).toBeGreaterThan(300);
  });
});
