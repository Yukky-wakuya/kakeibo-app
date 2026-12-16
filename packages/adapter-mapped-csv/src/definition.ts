/** 銀行・カードの CSV を正規化明細に変換するための宣言的な定義 */

/** 見出し名。`/…/` で囲むと正規表現 */
export type ColumnRef = string;

export interface MappingColumns {
  date: ColumnRef;
  /** 符号付きの金額 1 列 */
  amount?: ColumnRef;
  /** 出金（支出）列。amount の代わりに inflow と組で使う */
  outflow?: ColumnRef;
  /** 入金（収入）列 */
  inflow?: ColumnRef;
  store?: ColumnRef;
  item?: ColumnRef;
  memo?: ColumnRef;
  /** カードの利用者（本人・家族など） */
  holder?: ColumnRef;
}

export interface MappingDefinition {
  id: string;
  name: string;
  /** 登録する口座名 */
  account: string;
  columns: MappingColumns;
  /** amount 列の正の値の意味 */
  amountPositive?: "expense" | "income";
  /** amount 列の負の値: refund はマイナスの支出（または収入）、opposite は逆の種類 */
  negative?: "refund" | "opposite";
  /** この値の利用者は本人とみなしメモに残さない */
  holderSelf?: string[];
  /** 形式の判別に使う見出し（省略時は columns に書いた見出しすべて） */
  signature?: ColumnRef[];
}

const ID = /^[a-z0-9][a-z0-9-]{0,40}$/;

/** 定義の検証。問題があれば日本語のメッセージの配列を返す */
export function validateDefinition(d: MappingDefinition): string[] {
  const errors: string[] = [];
  if (!ID.test(d.id)) errors.push("ID は半角英小文字・数字・ハイフンで入力してください");
  if (!d.name.trim()) errors.push("形式の名前を入力してください");
  if (!d.account.trim()) errors.push("口座名を入力してください");
  if (!d.columns.date) errors.push("日付の列を選んでください");
  const single = Boolean(d.columns.amount);
  const pair = Boolean(d.columns.outflow || d.columns.inflow);
  if (single === pair)
    errors.push("金額は「符号付きの 1 列」か「出金・入金の列」のどちらかで指定してください");
  for (const ref of [...Object.values(d.columns), ...(d.signature ?? [])]) {
    if (typeof ref === "string" && ref.startsWith("/") && ref.endsWith("/") && ref.length > 2) {
      try {
        new RegExp(ref.slice(1, -1));
      } catch {
        errors.push(`正規表現 ${ref} が正しくありません`);
      }
    }
  }
  return errors;
}

export function matchesColumn(ref: ColumnRef, header: string): boolean {
  const h = header.trim();
  if (ref.length > 2 && ref.startsWith("/") && ref.endsWith("/")) return new RegExp(ref.slice(1, -1)).test(h);
  return h === ref.trim();
}

/** 見出し行の中で ref に当たる列の位置（なければ -1） */
export function findColumn(ref: ColumnRef, headers: readonly string[]): number {
  return headers.findIndex((h) => matchesColumn(ref, h));
}

export function referencedColumns(d: MappingDefinition): ColumnRef[] {
  return Object.values(d.columns).filter((v): v is string => typeof v === "string" && v !== "");
}
