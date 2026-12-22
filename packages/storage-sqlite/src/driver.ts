export type SqlValue = string | number | null;

/** SQL 実行の最小抽象。アプリ（tauri-plugin-sql）とテスト（node:sqlite）が実装する。 */
export interface SqlDriver {
  execute(
    sql: string,
    params?: readonly SqlValue[],
  ): Promise<{ rowsAffected: number; lastInsertId?: number }>;
  select<T>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
}
