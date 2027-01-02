import type { LedgerRepository } from "@oiko/core";
import { accountStore } from "./accounts";
import { categoryStore } from "./categories";
import { categoryRuleStore } from "./categoryRules";
import type { SqlDriver } from "./driver";
import { exclusionStore } from "./exclusions";
import { importStore } from "./imports";
import { linkStore } from "./links";
import { MIGRATIONS } from "./migrations";
import { settingStore } from "./settings";
import { transactionStore } from "./transactions";

/** 未適用の変更を 1 つずつ適用する。途中で止まっても半端なスキーマを残さない */
async function migrate(db: SqlDriver): Promise<void> {
  await db.execute("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
  const [row] = await db.select<{ v: number | null }>("SELECT MAX(version) AS v FROM schema_version");
  for (let v = row?.v ?? 0; v < MIGRATIONS.length; v++) {
    const change = (MIGRATIONS[v] as string).trim().replace(/;$/, "");
    await db.transaction(`${change};\nINSERT INTO schema_version (version) VALUES (${v + 1})`);
  }
}

/** 分野ごとの保存処理を 1 つの LedgerRepository にまとめる */
export function createLedgerRepository(db: SqlDriver): LedgerRepository {
  return {
    migrate: () => migrate(db),
    ...importStore(db),
    ...transactionStore(db),
    ...accountStore(db),
    ...categoryStore(db),
    ...categoryRuleStore(db),
    ...linkStore(db),
    ...exclusionStore(db),
    ...settingStore(db),
  };
}
