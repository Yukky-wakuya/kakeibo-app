import { existsSync, readFileSync } from "node:fs";
import type { LedgerRow, NormalizedEntry } from "@oiko/core";

export const readFixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/zaim/${name}`, import.meta.url)));

/** 利用者の実データ（private/ に置いた場合のみ。リポジトリには含めない） */
export const realCsvUrl = new URL("../../../private/zaim-real.csv", import.meta.url);
export const hasRealCsv = existsSync(realCsvUrl);

/** 取り込んだだけで何も変更していない取引を模す */
export function asLedgerRow(e: NormalizedEntry, id: number): LedgerRow {
  return {
    id,
    kind: e.kind,
    date: e.date,
    amount: e.amount,
    fromAccount: e.fromAccount,
    toAccount: e.toAccount,
    categoryId: null,
    categoryKind: e.categoryKind,
    category: e.category,
    subcategory: e.subcategory,
    item: e.item,
    memo: e.memo,
    store: e.store,
    currency: e.currency,
    originalAmount: e.originalAmount,
    includeInTotals: e.includeInTotals,
    personId: null,
    person: null,
    personManual: false,
    payload: e.payload,
    sourceKind: "zaim-csv",
    sourceLabel: "Zaim（CSV）",
    link: null,
  };
}
