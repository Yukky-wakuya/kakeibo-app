# Contract: core のポート

core（`@oiko/core`）が定義し、アダプターが実装するインターフェース。シグネチャは概略。

```ts
/** 取込元に依存しない正規化済み明細 */
interface NormalizedEntry {
  contentKey: string;      // 生データから計算した同一性キー
  occurrence: number;      // 同一 contentKey 内の出現順（1〜）
  payload: string[];       // 元の列値（不変で保存される）
  kind: 'payment' | 'income' | 'transfer' | 'balance';
  date: string;            // YYYY-MM-DD
  amount: number;          // 整数円
  fromAccount: string | null;
  toAccount: string | null;
  categoryKind: 'expense' | 'income' | null;
  category: string | null;
  subcategory: string | null;
  item: string; memo: string; store: string;
  currency: string; originalAmount: number;
  includeInTotals: boolean;
}

interface ImportError { line: number; message: string }

interface Importer {
  readonly sourceKind: string;          // 例 'zaim-csv'
  readonly sourceLabel: string;
  parse(bytes: Uint8Array): Promise<{ entries: NormalizedEntry[]; errors: ImportError[] }>;
}

interface Exporter {
  readonly formatId: string;            // 例 'zaim-csv'
  export(rows: LedgerRow[]): Uint8Array;
}

interface LedgerRepository {
  migrate(): Promise<void>;
  importEntries(sourceKind: string, label: string, fileName: string,
                entries: NormalizedEntry[], errorCount: number): Promise<ImportSummary>;
  listTransactions(filter: TransactionFilter): Promise<LedgerRow[]>;
  monthlySummary(month: string): Promise<MonthlySummary>;
  // 負担者・ルール・カテゴリの CRUD、取引の更新 …
}

/** SQL 実行の最小抽象（storage-sqlite が依存し、アプリ/テストが実装する） */
interface SqlDriver {
  execute(sql: string, params?: unknown[]): Promise<{ rowsAffected: number; lastInsertId?: number }>;
  select<T>(sql: string, params?: unknown[]): Promise<T[]>;
}
```

- `SqlDriver` は storage-sqlite パッケージ側に置く（core は SQL を知らない）。
- 新しい取込元は `Importer` を実装するパッケージを追加するだけで対応できる。
