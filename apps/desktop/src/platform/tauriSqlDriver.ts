import type { SqlDriver, SqlValue } from "@oiko/storage-sqlite";
import Database from "@tauri-apps/plugin-sql";

/**
 * tauri-plugin-sql による SqlDriver。DB ファイルはアプリのデータフォルダに置かれる。
 *
 * plugin-sql は接続プールを使うため、書き込みが並行すると SQLite が "database is locked" を返す。
 * 1 人で使うアプリなので、すべての SQL を 1 本の列に並べて順に実行する。
 */
export class TauriSqlDriver implements SqlDriver {
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(private readonly db: Database) {}

  static async open(path = "sqlite:oiko.db"): Promise<TauriSqlDriver> {
    return new TauriSqlDriver(await Database.load(path));
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  execute(sql: string, params: readonly SqlValue[] = []) {
    return this.enqueue(async () => {
      const r = await this.db.execute(sql, [...params]);
      return { rowsAffected: r.rowsAffected, lastInsertId: r.lastInsertId };
    });
  }

  transaction(sql: string): Promise<void> {
    return this.enqueue(async () => {
      try {
        // 1 回の execute に渡した文は、すべて同じ接続で順に実行される
        await this.db.execute(`BEGIN IMMEDIATE;\n${sql};\nCOMMIT`);
      } catch (e) {
        await this.db.execute("ROLLBACK").catch(() => undefined);
        throw e;
      }
    });
  }

  select<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    return this.enqueue(() => this.db.select<T[]>(sql, [...params]));
  }
}
