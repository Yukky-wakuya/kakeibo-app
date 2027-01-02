import type {
  Account,
  AccountBalance,
  AccountUsage,
  AiCategoryRule,
  Category,
  CategoryKind,
  CategoryRule,
  ClassifiableCategory,
  ExclusionRule,
  ImportSummary,
  LedgerRow,
  Link,
  LinkKind,
  MonthlySummary,
  NewExclusionRule,
  NewLink,
  NewTransferRule,
  NormalizedEntry,
  ParseResult,
  PeriodSummary,
  Report,
  StoredDefinition,
  TransactionFilter,
  TransactionPatch,
  TransferRule,
  UnclassifiedStore,
  WeeklyFacts,
} from "./model";

/** 取込元アダプターが実装する。新しい取込元はこれを実装するだけで追加できる。 */
export interface Importer {
  readonly sourceKind: string;
  readonly sourceLabel: string;
  /** ファイルの内容がこの形式かどうかを判定する */
  canParse(bytes: Uint8Array): boolean;
  parse(bytes: Uint8Array): Promise<ParseResult>;
}

/** お店をカテゴリに分類する外部サービス（AI）のアダプターが実装する。 */
export interface CategoryClassifier {
  /** stores と同じ順・同じ長さで、カテゴリの id（判断できなければ null）を返す */
  classify(
    stores: readonly { store: string; kind: CategoryKind }[],
    categories: readonly ClassifiableCategory[],
  ): Promise<(number | null)[]>;
}

/** 週間レポートのコメントを書く外部サービス（AI）のアダプターが実装する。 */
export interface ReportWriter {
  comment(facts: WeeklyFacts): Promise<string>;
}

/** 通知先のアダプターが実装する。 */
export interface Notifier {
  send(report: Report): Promise<void>;
}

export interface NewCategory {
  kind: CategoryKind;
  parentId: number | null;
  name: string;
}

export interface CategoryUpdate {
  name?: string;
  sortOrder?: number;
  hidden?: boolean;
  /** #rrggbb。null で既定の色に戻す（大カテゴリのみ） */
  color?: string | null;
  /** 絵文字。null で既定のアイコンに戻す（大カテゴリのみ） */
  icon?: string | null;
  /** 月の予算（1 円以上の整数）。null で予算なし（支出の大カテゴリのみ） */
  budget?: number | null;
}

/** 取り込みと、利用者が作った取込形式 */
export interface ImportRepository {
  importEntries(input: {
    sourceKind: string;
    sourceLabel: string;
    fileName: string;
    entries: readonly NormalizedEntry[];
    errorCount: number;
  }): Promise<Omit<ImportSummary, "errors">>;
  /** contentKeys のうち、取り込み済みのもの */
  findImportedKeys(sourceKind: string, contentKeys: readonly string[]): Promise<string[]>;
  /** 新しい明細が入った最後の取り込みの日時（ISO 形式）。手入力は数えない */
  lastImportAt(): Promise<string | null>;
  listImportDefinitions(): Promise<StoredDefinition[]>;
  /** 同じ id があれば置き換える */
  saveImportDefinition(definition: StoredDefinition): Promise<void>;
  deleteImportDefinition(id: string): Promise<void>;
}

/** 取引の閲覧・編集と集計 */
export interface TransactionRepository {
  listTransactions(filter: TransactionFilter): Promise<LedgerRow[]>;
  countTransactions(filter: TransactionFilter): Promise<number>;
  updateTransaction(id: number, patch: TransactionPatch): Promise<void>;
  monthlySummary(month: string): Promise<MonthlySummary>;
  /** 両端の日を含む期間の集計（YYYY-MM-DD） */
  periodSummary(from: string, to: string): Promise<PeriodSummary>;
  listMonths(): Promise<string[]>;
}

/** 口座と残高 */
export interface AccountRepository {
  listAccounts(): Promise<Account[]>;
  /** 名前は前後の空白を除く。空・同じ名前は失敗する */
  createAccount(name: string): Promise<number>;
  accountUsage(id: number): Promise<AccountUsage>;
  /** 取引やルールで使われている場合は moveToId が必須（それらを移動先へ付け替える）。基準残高は消える */
  deleteAccount(id: number, moveToId?: number): Promise<void>;
  /** すべての口座と、基準を登録した口座の現在残高 */
  listAccountBalances(): Promise<AccountBalance[]>;
  /** 口座の基準（asOf の日の終わりの残高）を登録・置き換える */
  setAccountBalance(accountId: number, asOf: string, amount: number): Promise<void>;
  clearAccountBalance(accountId: number): Promise<void>;
}

/** カテゴリ（色・アイコン・予算を含む） */
export interface CategoryRepository {
  listCategories(): Promise<Category[]>;
  /** 取引に付いているカテゴリの id を、件数の多い順に返す */
  listFrequentCategories(): Promise<number[]>;
  createCategory(input: NewCategory): Promise<number>;
  updateCategory(id: number, update: CategoryUpdate): Promise<void>;
  /** 取引が紐づく場合は moveToId が必須 */
  deleteCategory(id: number, moveToId?: number): Promise<void>;
}

/** お店ごとの分類ルール */
export interface ClassificationRepository {
  listCategoryRules(): Promise<CategoryRule[]>;
  /** AI の答えを保存する。利用者が決めたルールは上書きしない */
  saveAiCategoryRules(rules: readonly AiCategoryRule[]): Promise<void>;
  deleteCategoryRule(storeKey: string, kind: CategoryRule["kind"]): Promise<void>;
  /** カテゴリのない取引に分類ルールを適用し、件数を返す */
  applyCategoryRules(): Promise<number>;
  /** カテゴリのない取引（batchId を指定すればその取り込みの分だけ）に、同じお店の過去の取引で最も多いカテゴリを付け、件数を返す */
  fillCategoriesFromHistory(batchId?: number): Promise<number>;
  /** カテゴリも分類ルールもないお店（振替の組に入った取引は除く） */
  listUnclassifiedStores(): Promise<UnclassifiedStore[]>;
  /**
   * 利用者が取引のカテゴリを決める。お店の分類ルールとして覚え、同じお店の未分類の取引と、
   * AI のルールで付いていた取引もそろえる。null ならルールを消す。ほかに変えた件数を返す
   */
  assignCategory(transactionId: number, categoryId: number | null): Promise<number>;
}

/** 照合・重複・振替の組と、振替ルール */
export interface LinkRepository {
  listLinks(kind?: LinkKind): Promise<Link[]>;
  /** 既に別の組に属する取引を含む場合は失敗する。transfer 以外は 2 件以上が必要 */
  createLink(link: NewLink): Promise<number>;
  deleteLink(id: number): Promise<void>;
  setLinkCountedRole(id: number, role: string): Promise<void>;
  listTransferRules(): Promise<TransferRule[]>;
  /** 作成後すぐに適用する */
  createTransferRule(rule: NewTransferRule): Promise<number>;
  /** そのルールで振替にした組も消す */
  deleteTransferRule(id: number): Promise<void>;
  /** まだ組に属していない取引にルールを適用し、振替にした件数を返す */
  applyTransferRules(): Promise<number>;
}

/** いつも集計から外す取引のルール */
export interface ExclusionRepository {
  listExclusionRules(): Promise<ExclusionRule[]>;
  /** これから取り込む取引にも効く。条件が 1 つもなければ失敗する */
  createExclusionRule(rule: NewExclusionRule): Promise<number>;
  deleteExclusionRule(id: number): Promise<void>;
}

/** 秘密でない設定値 */
export interface SettingsRepository {
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
}

/** 帳簿の保存先アダプターが実装する。 */
export interface LedgerRepository
  extends ImportRepository,
    TransactionRepository,
    AccountRepository,
    CategoryRepository,
    ClassificationRepository,
    LinkRepository,
    ExclusionRepository,
    SettingsRepository {
  migrate(): Promise<void>;
}
