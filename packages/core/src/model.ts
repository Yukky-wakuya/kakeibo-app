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
  /** 取込元の表示名 */
  sourceLabel: string;
  /** 属している組（重なり・重複・振替） */
  link: LinkRef | null;
}

/** 取引が実際に集計に入るか（本人の設定と、組で外れていないこと） */
export const isCounted = (row: Pick<LedgerRow, "includeInTotals" | "link">) =>
  row.includeInTotals && (row.link === null || row.link.counted);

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

// ---------- 照合（002） ----------

/**
 * overlap: 通販の明細（detail）⇄ カードの請求（charge）
 * duplicate: 取込元の違う同じ明細（first / second）
 * transfer: 口座間の振替（out / in、集計に使う役割は none）
 */
export type LinkKind = "overlap" | "duplicate" | "transfer";
export type OverlapRole = "detail" | "charge";

export interface LinkRef {
  id: number;
  kind: LinkKind;
  role: string;
  /** この取引が組の中で集計に使われる側か */
  counted: boolean;
}

export interface LinkMember {
  transactionId: number;
  role: string;
}

export interface Link {
  id: number;
  kind: LinkKind;
  /** この役割の取引だけ集計に入る。"none" なら全員外れる */
  countedRole: string;
  ruleId: number | null;
  createdAt: string;
  members: LinkMember[];
}

export interface NewLink {
  kind: LinkKind;
  countedRole: string;
  ruleId?: number | null;
  members: LinkMember[];
}

export interface ReconcileRule {
  id: number;
  name: string;
  detailAccountId: number;
  chargeAccountId: number;
  /** 請求のお店に含まれる文字（空なら請求側口座の支出すべて） */
  chargeStorePattern: string;
  windowDays: number;
  prefer: OverlapRole;
}

export type NewReconcileRule = Omit<ReconcileRule, "id">;

// ---------- 取込形式（003） ----------

/** 取込形式の定義。中身（body）はアダプターだけが解釈する JSON 文字列 */
export interface StoredDefinition {
  id: string;
  name: string;
  body: string;
}

// ---------- 振替ルール（004） ----------

/** 相手側の記録がない振替（カードの引き落としなど）を、お店の文字で見分ける */
export interface TransferRule {
  id: number;
  storePattern: string;
  /** null ならすべての口座 */
  accountId: number | null;
}

export type NewTransferRule = Omit<TransferRule, "id">;

// ---------- 外部サービスとの同期（005） ----------

/** Oiko の取引と外部サービスの記録の対応 */
export interface SyncLink {
  provider: string;
  transactionId: number | null;
  remoteId: string;
  syncedAt: string;
}
