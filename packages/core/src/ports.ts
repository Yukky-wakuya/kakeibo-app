import type {
  Account,
  AccountBalance,
  Category,
  CategoryKind,
  ImportSummary,
  LedgerRow,
  Link,
  LinkKind,
  MonthlySummary,
  NewLink,
  NewReconcileRule,
  NewTransferRule,
  NormalizedEntry,
  ParseResult,
  ReconcileRule,
  StoredDefinition,
  SyncLink,
  TransactionFilter,
  TransactionPatch,
  TransferRule,
} from "./model";

/** 取込元アダプターが実装する。新しい取込元はこれを実装するだけで追加できる。 */
export interface Importer {
  readonly sourceKind: string;
  readonly sourceLabel: string;
  /** ファイルの内容がこの形式かどうかを判定する */
  canParse(bytes: Uint8Array): boolean;
  parse(bytes: Uint8Array): Promise<ParseResult>;
}

/** 書き出し形式のアダプターが実装する。 */
export interface Exporter {
  readonly formatId: string;
  readonly fileExtension: string;
  export(rows: readonly LedgerRow[]): Uint8Array;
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
}

/** 帳簿の保存先アダプターが実装する。 */
export interface LedgerRepository {
  migrate(): Promise<void>;

  importEntries(input: {
    sourceKind: string;
    sourceLabel: string;
    fileName: string;
    entries: readonly NormalizedEntry[];
    errorCount: number;
  }): Promise<Omit<ImportSummary, "errors">>;

  listTransactions(filter: TransactionFilter): Promise<LedgerRow[]>;
  countTransactions(filter: TransactionFilter): Promise<number>;
  updateTransaction(id: number, patch: TransactionPatch): Promise<void>;
  monthlySummary(month: string): Promise<MonthlySummary>;
  listMonths(): Promise<string[]>;

  listAccounts(): Promise<Account[]>;
  /** すべての口座と、基準を登録した口座の現在残高 */
  listAccountBalances(): Promise<AccountBalance[]>;
  /** 口座の基準（asOf の日の終わりの残高）を登録・置き換える */
  setAccountBalance(accountId: number, asOf: string, amount: number): Promise<void>;
  clearAccountBalance(accountId: number): Promise<void>;

  listCategories(): Promise<Category[]>;
  createCategory(input: NewCategory): Promise<number>;
  updateCategory(id: number, update: CategoryUpdate): Promise<void>;
  /** 取引が紐づく場合は moveToId が必須 */
  deleteCategory(id: number, moveToId?: number): Promise<void>;

  listReconcileRules(): Promise<ReconcileRule[]>;
  createReconcileRule(rule: NewReconcileRule): Promise<number>;
  updateReconcileRule(id: number, rule: NewReconcileRule): Promise<void>;
  /** ルールで作った組は残る */
  deleteReconcileRule(id: number): Promise<void>;

  listLinks(kind?: LinkKind): Promise<Link[]>;
  /** 既に別の組に属する取引を含む場合は失敗する。transfer 以外は 2 件以上が必要 */
  createLink(link: NewLink): Promise<number>;
  deleteLink(id: number): Promise<void>;
  setLinkCountedRole(id: number, role: string): Promise<void>;

  listImportDefinitions(): Promise<StoredDefinition[]>;
  /** 同じ id があれば置き換える */
  saveImportDefinition(definition: StoredDefinition): Promise<void>;
  deleteImportDefinition(id: string): Promise<void>;
  /** 取り込んだ取引のうちカテゴリのないものに、同じお店の過去の取引で最も多いカテゴリを付け、件数を返す */
  fillCategoriesFromHistory(batchId: number): Promise<number>;

  listTransferRules(): Promise<TransferRule[]>;
  /** 作成後すぐに適用する */
  createTransferRule(rule: NewTransferRule): Promise<number>;
  /** そのルールで振替にした組も消す */
  deleteTransferRule(id: number): Promise<void>;
  /** まだ組に属していない取引にルールを適用し、振替にした件数を返す */
  applyTransferRules(): Promise<number>;

  listSyncLinks(provider: string): Promise<SyncLink[]>;
  addSyncLink(provider: string, transactionId: number | null, remoteId: string): Promise<void>;
}
