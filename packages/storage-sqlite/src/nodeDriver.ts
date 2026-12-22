import { DatabaseSync } from "node:sqlite";
import type { SqlDriver, SqlValue } from "./driver";

/** Node 内蔵 SQLite による SqlDriver（テスト・CLI 用） */
export class NodeSqliteDriver implements SqlDriver {
  readonly db: DatabaseSync;

  constructor(path = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA foreign_keys = ON");
  }

  async execute(sql: string, params: readonly SqlValue[] = []) {
    const r = this.db.prepare(sql).run(...params);
    return { rowsAffected: Number(r.changes), lastInsertId: Number(r.lastInsertRowid) };
  }

  async select<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    return this.db.prepare(sql).all(...params) as T[];
  }
}
