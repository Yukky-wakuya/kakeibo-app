/** 取引の種類（Zaim の「方法」と同じ値） */
export type TransactionKind = "payment" | "income" | "transfer" | "balance";
export type CategoryKind = "expense" | "income";

/** 取込元に依存しない正規化済み明細。金額はすべて整数円。 */
export interface NormalizedEntry {
  /** 生データから計算した同一性キー */
  contentKey: string;
  /** 同一 contentKey 内の出現順（1 始まり） */
  occurrence: number;
  /** 元の列値（不変で保存する） */
  payload: string[];
  /** 元ファイルでの行番号 */
  line: number;
  kind: TransactionKind;
  date: string;
  amount: number;
  fromAccount: string | null;
  toAccount: string | null;
  categoryKind: CategoryKind | null;
  category: string | null;
  subcategory: string | null;
  item: string;
  memo: string;
  store: string;
  currency: string;
  originalAmount: number;
  includeInTotals: boolean;
}

export interface ImportError {
  line: number;
  message: string;
}

export interface ParseResult {
  entries: NormalizedEntry[];
  errors: ImportError[];
}

export interface ImportSummary {
  batchId: number;
  newCount: number;
  existingCount: number;
  errorCount: number;
  errors: ImportError[];
}

export interface Account {
  id: number;
  name: string;
}

export interface Category {
  id: number;
  kind: CategoryKind;
  parentId: number | null;
  name: string;
  sortOrder: number;
  hidden: boolean;
}

export interface Person {
  id: number;
  name: string;
  sortOrder: number;
}

export type RuleField = "account" | "store" | "category" | "subcategory" | "tag" | "item";
export type RuleMatch = "exact" | "contains";

export interface PersonRule {
  id: number;
  field: RuleField;
  match: RuleMatch;
  pattern: string;
  personId: number;
  priority: number;
}

/** 一覧・書き出しで使う、名前を解決済みの取引 */
export interface LedgerRow {
  id: number;
  kind: TransactionKind;
  date: string;
  amount: number;
  fromAccount: string | null;
  toAccount: string | null;
  categoryId: number | null;
  categoryKind: CategoryKind | null;
  category: string | null;
  subcategory: string | null;
  item: string;
  memo: string;
  store: string;
  currency: string;
  originalAmount: number;
  includeInTotals: boolean;
  personId: number | null;
  person: string | null;
  personManual: boolean;
  /** 取り込んだ元の列値 */
  payload: string[];
  sourceKind: string;
}

export interface TransactionFilter {
  from?: string;
  to?: string;
  accountId?: number;
  categoryId?: number;
  /** null を指定すると負担者未設定の取引 */
  personId?: number | null;
  keyword?: string;
  /** 既定は新しい日付順。書き出しでは取り込み順を使う */
  sort?: "date-desc" | "import-order";
  limit?: number;
  offset?: number;
}

export interface AmountByKey {
  key: string;
  id: number | null;
  amount: number;
}

export interface MonthlySummary {
  month: string;
  income: number;
  expense: number;
  balance: number;
  expenseByCategory: AmountByKey[];
  expenseBySubcategory: AmountByKey[];
  expenseByPerson: AmountByKey[];
}

export interface TransactionPatch {
  categoryId?: number | null;
  /** null で負担者を外す。undefined なら変更しない */
  personId?: number | null;
  /** 手動指定を解除してルールに戻す */
  resetPersonToRules?: boolean;
  includeInTotals?: boolean;
  memo?: string;
}
