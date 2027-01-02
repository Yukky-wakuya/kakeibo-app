/** 取引の種類（Zaim の「方法」と同じ値） */
export type TransactionKind = "payment" | "income" | "transfer" | "balance";
export type CategoryKind = "expense" | "income";

/** 取引の種類に付けられるカテゴリの種類。振替・残高調整にはカテゴリがない */
export function categoryKindOf(kind: ClassifiableKind): CategoryKind;
export function categoryKindOf(kind: TransactionKind): CategoryKind | null;
export function categoryKindOf(kind: TransactionKind): CategoryKind | null {
  return kind === "payment" ? "expense" : kind === "income" ? "income" : null;
}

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
  /** お店ではなく品目で分類する（1 つのお店でいろいろなものを買う通販） */
  classifyByItem?: boolean;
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
  /** 表示色（#rrggbb）。null なら既定の色 */
  color: string | null;
  /** 絵文字のアイコン。null なら既定のアイコン */
  icon: string | null;
  /** 月の予算（円）。支出の大カテゴリだけが持つ。null なら予算なし */
  budget: number | null;
}

/** 口座を使っているものの件数（削除の確認に使う） */
export interface AccountUsage {
  /** 支払元・入金先にしている取引 */
  transactions: number;
  /** 照合ルール・振替ルール */
  rules: number;
}

/** 口座の残高。基準（asOf の日の終わりの残高 baseAmount）を登録した口座だけ balance を持つ */
export interface AccountBalance {
  accountId: number;
  name: string;
  asOf: string | null;
  baseAmount: number | null;
  /** 基準残高 + 基準日より後の取引の増減。未登録なら null */
  balance: number | null;
}

/** 手入力する取引（カテゴリ・口座は名前で指定し、なければ登録される） */
export interface ManualEntryInput {
  kind: "payment" | "income" | "transfer";
  date: string;
  amount: number;
  category: string | null;
  subcategory: string | null;
  /** 支出・振替の出どころ */
  fromAccount: string | null;
  /** 収入・振替の行き先 */
  toAccount: string | null;
  store: string;
  item: string;
  memo: string;
}

/** 名前を解決済みの取引 */
export interface LedgerRow {
  id: number;
  kind: TransactionKind;
  date: string;
  /** 利用者が日付を直した取引の、取り込んだときの日付。直していなければ null */
  originalDate: string | null;
  amount: number;
  fromAccount: string | null;
  toAccount: string | null;
  categoryId: number | null;
  /** 付けられるカテゴリの種類（未分類でも入る。振替・残高調整は null） */
  categoryKind: CategoryKind | null;
  category: string | null;
  subcategory: string | null;
  item: string;
  memo: string;
  store: string;
  /** 利用者が直した取引の、取り込んだときの品目・お店。直していなければ null */
  originalItem: string | null;
  originalStore: string | null;
  includeInTotals: boolean;
  sourceKind: string;
  /** お店ではなく品目で分類する取引 */
  classifyByItem: boolean;
  /** 取込元の表示名 */
  sourceLabel: string;
  /** 属している組（重なり・重複・振替） */
  link: LinkRef | null;
  /** この取引を集計から外している除外ルール */
  exclusionRuleId: number | null;
}

/** 取引が実際に集計に入るか（本人の設定・組・除外ルールのどれでも外れていないこと） */
export const isCounted = (row: Pick<LedgerRow, "includeInTotals" | "link" | "exclusionRuleId">) =>
  row.includeInTotals && row.exclusionRuleId === null && (row.link === null || row.link.counted);

export interface TransactionFilter {
  from?: string;
  to?: string;
  accountId?: number;
  /** 大カテゴリなら内訳も含む。"none" は未分類の支出・収入 */
  categoryId?: number | "none";
  keyword?: string;
  /** true なら組（照合・重複・振替）に入っている取引だけ */
  linked?: boolean;
  /** この取り込みで入った取引だけ */
  batchId?: number;
  /** この組の取引だけ */
  linkId?: number;
  /** 既定は新しい日付順。組の候補を探すときは取り込み順を使う */
  sort?: "date-desc" | "import-order";
  limit?: number;
  offset?: number;
}

export interface AmountByKey {
  key: string;
  id: number | null;
  amount: number;
}

export interface PeriodSummary {
  income: number;
  expense: number;
  balance: number;
  expenseByCategory: AmountByKey[];
  expenseBySubcategory: AmountByKey[];
}

export interface MonthlySummary extends PeriodSummary {
  month: string;
}

export interface TransactionPatch {
  categoryId?: number | null;
  includeInTotals?: boolean;
  /** 日付（YYYY-MM-DD）・お店・品目を直す。取り込んだときの値は original… に残る */
  date?: string;
  store?: string;
  item?: string;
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
  createdAt: string;
  members: LinkMember[];
}

export interface NewLink {
  kind: LinkKind;
  countedRole: string;
  members: LinkMember[];
}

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
  /** このルールで振替にした取引の件数 */
  applied: number;
}

export type NewTransferRule = Omit<TransferRule, "id" | "applied">;

// ---------- 除外ルール（017） ----------

/** 当てはまる取引をいつも集計から外す。null・空の条件は問わない。条件はすべて満たす必要がある */
export interface ExclusionRule {
  id: number;
  kind: ClassifiableKind | null;
  /** 大カテゴリなら内訳も含む */
  categoryId: number | null;
  /** 支払元・入金先のどちらか */
  accountId: number | null;
  /** お店に含まれる文字 */
  storePattern: string;
  /** いま当てはまる取引の件数 */
  applied: number;
}

export type NewExclusionRule = Omit<ExclusionRule, "id" | "applied">;

// ---------- 分類ルール（009） ----------

/** お店を分類できる取引の種類 */
export type ClassifiableKind = "payment" | "income";

/** 「お店 → カテゴリ」の固定の分類 */
export interface CategoryRule {
  storeKey: string;
  /** 表示用のお店の名前 */
  store: string;
  kind: ClassifiableKind;
  /** null なら AI が判断できなかったお店（もう一度は聞かない） */
  categoryId: number | null;
  origin: "user" | "ai";
}

export type AiCategoryRule = Omit<CategoryRule, "origin">;

/** カテゴリも分類ルールもないお店 */
export interface UnclassifiedStore {
  storeKey: string;
  store: string;
  kind: ClassifiableKind;
  /** store がお店ではなく、買った商品の名前 */
  isItem: boolean;
}

/** 分類先として AI に見せるカテゴリ */
export interface ClassifiableCategory {
  id: number;
  kind: CategoryKind;
  /** 「食費 / 食料品」の形 */
  label: string;
}

// ---------- 予算・週間レポート（011・012） ----------

export interface BudgetStatus {
  categoryId: number;
  name: string;
  budget: number;
  spent: number;
  /** 予算の残り。超えていればマイナス */
  rest: number;
}

/** 両端を含む期間（YYYY-MM-DD） */
export interface Period {
  from: string;
  to: string;
}

export interface WeeklyFacts extends Period {
  /** 集計に入る収入・支出の件数 */
  count: number;
  income: number;
  expense: number;
  /** 7 日前の同じ長さの期間 */
  previousIncome: number;
  previousExpense: number;
  /** 支出の割り振り（二人共通・個人・割り振りなし）。合計は expense */
  owners: { name: string; amount: number; previous: number }[];
  /** 期間の最終日を含む月の、最終日までに予算を超えたカテゴリ。予算を 1 つも決めていなければ null */
  overBudget: BudgetStatus[] | null;
}

/** 通知先に送る文章 */
export interface Report {
  title: string;
  /** 空行で段落を区切った、書式なしの文章 */
  body: string;
}
