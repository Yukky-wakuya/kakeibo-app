import {
  assignOccurrences,
  computeContentKey,
  type ImportError,
  type Importer,
  type NormalizedEntry,
  type ParseResult,
  type TransactionKind,
} from "@oiko/core";
import { type CsvRow, decodeText, parseCsv } from "@oiko/csv-kit";
import { findColumn, type MappingDefinition, referencedColumns } from "./definition";
import { looksLikeData, parseAmount, parseDate } from "./values";

/** 見出し行を探す範囲（先頭の説明行を読み飛ばすため） */
const HEADER_SCAN = 20;

export const MAPPED_SOURCE_PREFIX = "mapped:";

interface Located {
  headerIndex: number;
  index: Record<keyof MappingDefinition["columns"], number>;
}

/** 定義に書いた見出しがすべてそろう行を見出し行とする */
export function locateHeader(def: MappingDefinition, rows: readonly CsvRow[]): Located | null {
  const signature = def.signature?.length ? def.signature : referencedColumns(def);
  for (let i = 0; i < Math.min(rows.length, HEADER_SCAN); i++) {
    const headers = (rows[i] as CsvRow).fields;
    if (!signature.every((ref) => findColumn(ref, headers) >= 0)) continue;
    const col = (ref: string | undefined) => (ref ? findColumn(ref, headers) : -1);
    const c = def.columns;
    if (col(c.date) < 0) continue;
    return {
      headerIndex: i,
      index: {
        date: col(c.date),
        amount: col(c.amount),
        outflow: col(c.outflow),
        inflow: col(c.inflow),
        store: col(c.store),
        item: col(c.item),
        memo: col(c.memo),
        holder: col(c.holder),
      },
    };
  }
  return null;
}

type Draft = Omit<NormalizedEntry, "occurrence">;

export class MappedCsvImporter implements Importer {
  readonly sourceKind: string;
  readonly sourceLabel: string;

  constructor(readonly definition: MappingDefinition) {
    this.sourceKind = `${MAPPED_SOURCE_PREFIX}${definition.id}`;
    this.sourceLabel = definition.name;
  }

  canParse(bytes: Uint8Array): boolean {
    try {
      return locateHeader(this.definition, parseCsv(decodeText(bytes).text)) !== null;
    } catch {
      return false;
    }
  }

  async parse(bytes: Uint8Array): Promise<ParseResult> {
    const rows = parseCsv(decodeText(bytes).text);
    const located = locateHeader(this.definition, rows);
    if (!located) {
      return {
        entries: [],
        errors: [{ line: 1, message: `「${this.definition.name}」の見出し行が見つかりません` }],
      };
    }
    const errors: ImportError[] = [];
    const drafts: Draft[] = [];
    for (const row of rows.slice(located.headerIndex + 1)) {
      const result = this.toDraft(row, located);
      if (result === null) continue;
      if (typeof result === "string") {
        errors.push({ line: row.line, message: result });
        continue;
      }
      const { keyFields, ...draft } = result;
      drafts.push({ ...draft, contentKey: await computeContentKey(keyFields) });
    }
    return { entries: assignOccurrences(drafts), errors };
  }

  /** 明細でない行は null、解釈できない行はエラーメッセージ */
  private toDraft(row: CsvRow, { index }: Located): (Draft & { keyFields: string[] }) | string | null {
    const cell = (i: number) => (i >= 0 ? (row.fields[i] ?? "").trim() : "");
    const def = this.definition;
    const dateCell = cell(index.date);
    if (!looksLikeData(dateCell)) return null;
    const date = parseDate(dateCell);
    if (!date) return `日付「${dateCell}」を解釈できません`;

    let kind: TransactionKind;
    let amount: number;
    if (index.amount >= 0) {
      const v = parseAmount(cell(index.amount));
      if (v === null) return "金額が空です";
      if (Number.isNaN(v)) return `金額「${cell(index.amount)}」を解釈できません`;
      const positive = def.amountPositive === "income" ? "income" : "payment";
      const opposite = positive === "income" ? "payment" : "income";
      if (v < 0 && def.negative === "opposite") {
        kind = opposite;
        amount = -v;
      } else {
        kind = positive;
        amount = v;
      }
    } else {
      const out = parseAmount(cell(index.outflow));
      const inn = parseAmount(cell(index.inflow));
      if (Number.isNaN(out) || Number.isNaN(inn)) return "出金・入金の金額を解釈できません";
      if (out && inn) return "出金と入金の両方に金額があります";
      if (inn) {
        kind = "income";
        amount = inn;
      } else if (out !== null) {
        kind = "payment";
        amount = out ?? 0;
      } else if (inn !== null) {
        kind = "income";
        amount = 0;
      } else return "出金・入金のどちらにも金額がありません";
    }

    const holder = cell(index.holder);
    const memoParts = [cell(index.memo)];
    if (holder && !(def.holderSelf ?? []).includes(holder)) memoParts.push(`利用者: ${holder}`);
    const isPayment = kind === "payment";
    return {
      keyFields: [
        dateCell,
        cell(index.amount),
        cell(index.outflow),
        cell(index.inflow),
        cell(index.store),
        cell(index.item),
        holder,
      ],
      contentKey: "",
      payload: row.fields,
      line: row.line,
      kind,
      date,
      amount,
      fromAccount: isPayment ? def.account : null,
      toAccount: isPayment ? null : def.account,
      categoryKind: isPayment ? "expense" : "income",
      category: null,
      subcategory: null,
      item: cell(index.item),
      memo: memoParts.filter(Boolean).join(" "),
      store: cell(index.store),
      currency: "JPY",
      originalAmount: amount,
      includeInTotals: true,
    };
  }
}
