export type SqlValue = string | number | null;

/** SQL 実行の最小抽象。アプリ（tauri-plugin-sql）とテスト（node:sqlite）が実装する。 */
export interface SqlDriver {
  execute(
    sql: string,
    params?: readonly SqlValue[],
  ): Promise<{ rowsAffected: number; lastInsertId?: number }>;
  /**
   * 複数の文を 1 つのトランザクションとして実行する。失敗したらすべて取り消す。
   * 接続プールでは文ごとに別の接続になりうるため、まとめて 1 回で渡す（値の埋め込みはできない）
   */
  transaction(sql: string): Promise<void>;
  select<T>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
}
