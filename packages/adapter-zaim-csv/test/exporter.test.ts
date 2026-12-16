import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ZaimCsvExporter } from "../src/exporter";
import { ZaimCsvImporter } from "../src/importer";
import { asLedgerRow, hasRealCsv, readFixture, realCsvUrl } from "./helpers";

const importer = new ZaimCsvImporter();
const exporter = new ZaimCsvExporter();
const decode = (b: Uint8Array) => new TextDecoder().decode(b);

describe("ZaimCsvExporter", () => {
  it("変更していない取引は元の CSV とバイト単位で一致する", async () => {
    const original = readFixture("sample-utf8.csv");
    const { entries } = await importer.parse(original);
    expect(decode(exporter.export(entries.map(asLedgerRow)))).toBe(decode(original));
  });

  it("Shift_JIS から取り込んでも UTF-8 で同じ内容を書き出す", async () => {
    const { entries } = await importer.parse(readFixture("sample-sjis.csv"));
    expect(decode(exporter.export(entries.map(asLedgerRow)))).toBe(decode(readFixture("sample-utf8.csv")));
  });

  it("変更した項目は書き出しに反映され、再取り込みで同じ値になる（性質）", async () => {
    const { entries } = await importer.parse(readFixture("sample-utf8.csv"));
    const rows = entries.map(asLedgerRow);
    const edit = fc.record({
      index: fc.nat({ max: rows.length - 1 }),
      category: fc.option(fc.constantFrom("サブスク", "食費", "その他"), { nil: null }),
      subcategory: fc.option(fc.constantFrom("AI サービス", "外食"), { nil: null }),
      memo: fc.string({ unit: fc.constantFrom("a", "あ", " ", ",", '"', "#", "\n") }),
      includeInTotals: fc.boolean(),
    });
    await fc.assert(
      fc.asyncProperty(edit, async (e) => {
        const target = rows[e.index];
        if (!target) return;
        const changed = { ...target, ...e };
        const back = await importer.parse(exporter.export([changed]));
        expect(back.errors).toEqual([]);
        const r = back.entries[0];
        const hasCategory = changed.kind === "payment" || changed.kind === "income";
        expect(r).toMatchObject({
          memo: e.memo,
          includeInTotals: e.includeInTotals,
          category: hasCategory ? e.category : null,
          subcategory: hasCategory ? e.subcategory : null,
          amount: target.amount,
          date: target.date,
        });
      }),
      { numRuns: 200 },
    );
  });

  it.skipIf(!hasRealCsv)("利用者の実データも往復でバイト一致する（ローカルのみ）", async () => {
    const original = new Uint8Array(readFileSync(realCsvUrl));
    const { entries } = await importer.parse(original);
    expect(decode(exporter.export(entries.map(asLedgerRow)))).toBe(decode(original));
  });
});
