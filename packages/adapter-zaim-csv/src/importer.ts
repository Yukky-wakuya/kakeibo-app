import {
  assignOccurrences,
  computeContentKey,
  type ImportError,
  type Importer,
  type NormalizedEntry,
  type ParseResult,
  type TransactionKind,
} from "@oiko/core";
import { decodeText, parseCsv } from "@oiko/csv-kit";
import { COL, EXCLUDE, NONE, ZAIM_HEADER, ZAIM_SOURCE_KIND } from "./format";

const KINDS: readonly TransactionKind[] = ["payment", "income", "transfer", "balance"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const INT = /^-?\d+$/;

const orNull = (v: string) => (v === NONE || v === "" ? null : v);
const orEmpty = (v: string) => (v === NONE ? "" : v);

function headerMatches(fields: readonly string[] | undefined): boolean {
  return (
    fields !== undefined &&
    fields.length === ZAIM_HEADER.length &&
    ZAIM_HEADER.every((h, i) => fields[i] === h)
  );
}

type Draft = Omit<NormalizedEntry, "occurrence">;

function toDraft(fields: string[], line: number, contentKey: string): Draft | string {
  const f = (i: number) => fields[i] as string;
  if (!DATE.test(f(COL.date))) return `日付「${f(COL.date)}」を解釈できません`;
  const kind = f(COL.kind) as TransactionKind;
  if (!KINDS.includes(kind)) return `方法「${f(COL.kind)}」は不明です`;
  const nums = [COL.income, COL.expense, COL.transfer, COL.balance, COL.originalAmount] as const;
  for (const i of nums) if (!INT.test(f(i))) return `金額「${f(i)}」（${ZAIM_HEADER[i]}）を解釈できません`;
  const amountCol = {
    payment: COL.expense,
    income: COL.income,
    transfer: COL.transfer,
    balance: COL.balance,
  }[kind];
  const categoryKind = kind === "payment" ? "expense" : kind === "income" ? "income" : null;
  return {
    contentKey,
    payload: fields,
    line,
    kind,
    date: f(COL.date),
    amount: Number(f(amountCol)),
    fromAccount: orNull(f(COL.from)),
    toAccount: orNull(f(COL.to)),
    categoryKind,
    category: categoryKind ? orNull(f(COL.category)) : null,
    subcategory: categoryKind ? orNull(f(COL.subcategory)) : null,
    item: f(COL.item),
    memo: f(COL.memo),
    store: orEmpty(f(COL.store)),
    currency: f(COL.currency),
    originalAmount: Number(f(COL.originalAmount)),
    includeInTotals: f(COL.totals) !== EXCLUDE,
  };
}

export class ZaimCsvImporter implements Importer {
  readonly sourceKind = ZAIM_SOURCE_KIND;
  readonly sourceLabel = "Zaim（CSV）";

  canParse(bytes: Uint8Array): boolean {
    try {
      // 途中で切ると多バイト文字が壊れて文字コード判別を誤るため、最初の改行までをデコードする
      const nl = bytes.indexOf(0x0a);
      const head = bytes.subarray(0, nl === -1 ? Math.min(bytes.length, 4096) : nl);
      const firstLine = decodeText(head).text.replace(/\r$/, "");
      return headerMatches(firstLine.split(","));
    } catch {
      return false;
    }
  }

  async parse(bytes: Uint8Array): Promise<ParseResult> {
    const rows = parseCsv(decodeText(bytes).text);
    const [header, ...body] = rows;
    if (!headerMatches(header?.fields)) {
      return { entries: [], errors: [{ line: 1, message: "Zaim の CSV のヘッダーと一致しません" }] };
    }
    const errors: ImportError[] = [];
    const drafts: Draft[] = [];
    for (const row of body) {
      if (row.fields.length !== ZAIM_HEADER.length) {
        errors.push({ line: row.line, message: `列数が ${row.fields.length} です（16 列が必要）` });
        continue;
      }
      const draft = toDraft(row.fields, row.line, await computeContentKey(row.fields));
      if (typeof draft === "string") errors.push({ line: row.line, message: draft });
      else drafts.push(draft);
    }
    return { entries: assignOccurrences(drafts), errors };
  }
}
