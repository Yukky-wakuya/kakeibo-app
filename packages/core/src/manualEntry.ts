import type { ManualEntryInput, NormalizedEntry } from "./model";
import type { LedgerRepository } from "./ports";

export const MANUAL_SOURCE_KIND = "manual";
export const MANUAL_SOURCE_LABEL = "手入力";

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function validDate(s: string): boolean {
  const m = DATE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

const clean = (s: string | null) => {
  const t = s?.trim() ?? "";
  return t === "" ? null : t;
};

/**
 * 手入力を検証して正規化明細にする。id は呼び出し側が一意な値（UUID など）を渡す。
 * 生明細（payload）には入力した値をそのまま残す。
 */
export function manualEntry(input: ManualEntryInput, id: string): NormalizedEntry {
  if (!validDate(input.date)) throw new Error(`日付「${input.date}」を解釈できません`);
  if (!Number.isSafeInteger(input.amount)) throw new Error("金額は整数（円）で入力してください");
  const from = clean(input.fromAccount);
  const to = clean(input.toAccount);
  const category = clean(input.category);
  const subcategory = clean(input.subcategory);
  if (input.kind === "payment" && !from) throw new Error("支払元の口座を入力してください");
  if (input.kind === "income" && !to) throw new Error("入金先の口座を入力してください");
  if (input.kind === "transfer") {
    if (!from || !to) throw new Error("振替の口座を 2 つ入力してください");
    if (from === to) throw new Error("振替には別の口座を選んでください");
  }
  if (subcategory && !category) throw new Error("内訳だけでなくカテゴリを選んでください");
  const categoryKind = input.kind === "payment" ? "expense" : input.kind === "income" ? "income" : null;
  const store = input.store.trim();
  const item = input.item.trim();
  const memo = input.memo.trim();
  return {
    contentKey: `${MANUAL_SOURCE_KIND}:${id}`,
    occurrence: 1,
    payload: [
      input.date,
      input.kind,
      category ?? "",
      subcategory ?? "",
      input.kind === "income" ? "" : (from ?? ""),
      input.kind === "payment" ? "" : (to ?? ""),
      item,
      memo,
      store,
      String(input.amount),
    ],
    line: 1,
    kind: input.kind,
    date: input.date,
    amount: input.amount,
    fromAccount: input.kind === "income" ? null : from,
    toAccount: input.kind === "payment" ? null : to,
    categoryKind,
    category: categoryKind ? category : null,
    subcategory: categoryKind ? subcategory : null,
    item,
    memo,
    store,
    currency: "JPY",
    originalAmount: input.amount,
    includeInTotals: true,
  };
}

/** 手入力の取引を取込元「手入力」の生明細として保存し、振替ルールを適用する */
export async function addManualTransaction(
  repo: LedgerRepository,
  input: ManualEntryInput,
  id: string,
): Promise<void> {
  const entry = manualEntry(input, id);
  await repo.importEntries({
    sourceKind: MANUAL_SOURCE_KIND,
    sourceLabel: MANUAL_SOURCE_LABEL,
    fileName: MANUAL_SOURCE_LABEL,
    entries: [entry],
    errorCount: 0,
  });
  await repo.applyTransferRules();
}
