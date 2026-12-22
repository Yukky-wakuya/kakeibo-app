import { type Exporter, isCounted, type LedgerRow } from "@oiko/core";
import { writeCsv } from "@oiko/csv-kit";
import { COL, EXCLUDE, INCLUDE, NONE, ZAIM_HEADER, ZAIM_SOURCE_KIND, zaimExtraQuote } from "./format";

const dash = (v: string | null) => v ?? NONE;

/** 現在の取引の値から Zaim の 16 列を作る */
function derive(row: LedgerRow): string[] {
  const amountFor = (k: LedgerRow["kind"]) => String(row.kind === k ? row.amount : 0);
  const hasCategory = row.kind === "payment" || row.kind === "income";
  return [
    row.date,
    row.kind,
    hasCategory ? dash(row.category) : NONE,
    hasCategory ? dash(row.subcategory) : NONE,
    dash(row.fromAccount),
    dash(row.toAccount),
    row.item,
    row.memo,
    row.store,
    row.currency,
    amountFor("income"),
    amountFor("payment"),
    amountFor("transfer"),
    amountFor("balance"),
    String(row.originalAmount),
    // 照合で集計から外れた側も「集計に含めない」として書き出す
    isCounted(row) ? INCLUDE : EXCLUDE,
  ];
}

/** 元の列値を正規化したときに現在値と同じ意味かどうか */
function sameMeaning(col: number, original: string, derived: string): boolean {
  if (original === derived) return true;
  if (col === COL.store) return (original === NONE ? "" : original) === derived;
  if (col === COL.totals) return (original !== EXCLUDE) === (derived !== EXCLUDE);
  if (col === COL.category || col === COL.subcategory || col === COL.from || col === COL.to) {
    return (original === "" ? NONE : original) === derived;
  }
  return false;
}

/** 変更されていない項目は取り込んだ元の値をそのまま使い、Zaim との往復で値が変わらないようにする */
export function toZaimFields(row: LedgerRow): string[] {
  const derived = derive(row);
  if (row.sourceKind !== ZAIM_SOURCE_KIND || row.payload.length !== ZAIM_HEADER.length) return derived;
  return derived.map((d, i) => {
    const original = row.payload[i] as string;
    return sameMeaning(i, original, d) ? original : d;
  });
}

export class ZaimCsvExporter implements Exporter {
  readonly formatId = ZAIM_SOURCE_KIND;
  readonly fileExtension = "csv";

  export(rows: readonly LedgerRow[]): Uint8Array {
    const text = writeCsv([[...ZAIM_HEADER], ...rows.map(toZaimFields)], { extraQuote: zaimExtraQuote });
    return new TextEncoder().encode(text);
  }
}
