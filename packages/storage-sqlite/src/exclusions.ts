import { type ExclusionRepository, type ExclusionRule, type NewExclusionRule, storeKey } from "@oiko/core";
import type { SqlDriver, SqlValue } from "./driver";
import { chunks, count, looseKey, placeholders } from "./sql";

/**
 * 取引 t が除外ルール x に当てはまる条件。お店の表記ゆれは SQL で比べられないため、
 * 当てはまるお店の一覧（exclusion_rule_stores）を取り込みのたびに作っておく
 */
const MATCHES = `t.kind IN ('payment', 'income')
  AND (x.kind IS NULL OR x.kind = t.kind)
  AND (x.category_id IS NULL OR x.category_id = t.category_id
       OR x.category_id = (SELECT xc.parent_id FROM categories xc WHERE xc.id = t.category_id))
  AND (x.account_id IS NULL OR x.account_id = t.from_account_id OR x.account_id = t.to_account_id)
  AND (x.store_pattern = '' OR EXISTS (
    SELECT 1 FROM exclusion_rule_stores xs WHERE xs.rule_id = x.id AND xs.store = t.store))`;

/** 取引 t を集計から外している除外ルールの id（なければ NULL） */
export const EXCLUSION_RULE_ID = `(SELECT MIN(x.id) FROM exclusion_rules x WHERE ${MATCHES})`;

/** お店で外すルールに、当てはまるお店の表記を覚えさせる。取引を足したあとに呼ぶ */
export async function refreshExclusionStores(db: SqlDriver): Promise<void> {
  const rules = await db.select<{ id: number; store_pattern: string }>(
    "SELECT id, store_pattern FROM exclusion_rules WHERE store_pattern <> ''",
  );
  if (rules.length === 0) return;
  const stores = (
    await db.select<{ store: string }>("SELECT DISTINCT store FROM transactions WHERE store <> ''")
  ).map((r) => ({ store: r.store, key: looseKey(r.store) }));
  for (const rule of rules) {
    const pattern = looseKey(rule.store_pattern);
    for (const part of chunks(stores.filter((s) => s.key.includes(pattern)))) {
      await db.execute(
        `INSERT OR IGNORE INTO exclusion_rule_stores (rule_id, store) VALUES ${placeholders(part.length, 2)}`,
        part.flatMap((s) => [rule.id, s.store]),
      );
    }
  }
}

/** 消したい口座・カテゴリが除外ルールの条件なら止める（移動先に付け替えると、関係のない取引まで外れるため） */
export async function assertNoExclusionRule(
  db: SqlDriver,
  column: "account_id" | "category_id",
  ids: readonly number[],
): Promise<void> {
  const used = await count(
    db,
    `SELECT COUNT(*) AS n FROM exclusion_rules WHERE ${column} IN (${ids.map(() => "?").join(",")})`,
    [...ids],
  );
  if (used > 0)
    throw new Error("除外ルールの条件に使われています。先に「取引一覧」の除外ルールを消してください");
}

export function exclusionStore(db: SqlDriver): ExclusionRepository {
  async function listExclusionRules(): Promise<ExclusionRule[]> {
    const rows = await db.select<{
      id: number;
      kind: ExclusionRule["kind"];
      category_id: number | null;
      account_id: number | null;
      store_pattern: string;
      applied: number;
    }>(
      `SELECT x.*, (SELECT COUNT(*) FROM transactions t WHERE ${MATCHES}) AS applied
       FROM exclusion_rules x ORDER BY x.id`,
    );
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      categoryId: r.category_id,
      accountId: r.account_id,
      storePattern: r.store_pattern,
      applied: r.applied,
    }));
  }

  async function createExclusionRule(rule: NewExclusionRule): Promise<number> {
    const pattern = rule.storePattern.trim();
    if (pattern && !storeKey(pattern)) throw new Error("お店に含まれる文字を入力してください");
    if (!rule.kind && rule.categoryId === null && rule.accountId === null && !pattern)
      throw new Error("条件を 1 つ以上選んでください");
    const params: SqlValue[] = [rule.kind, rule.categoryId, rule.accountId, pattern];
    const same = await count(
      db,
      `SELECT COUNT(*) AS n FROM exclusion_rules
       WHERE kind IS ? AND category_id IS ? AND account_id IS ? AND store_pattern = ?`,
      params,
    );
    if (same > 0) throw new Error("同じ除外ルールが既にあります");
    const r = await db.execute(
      "INSERT INTO exclusion_rules (kind, category_id, account_id, store_pattern) VALUES (?, ?, ?, ?)",
      params,
    );
    await refreshExclusionStores(db);
    return Number(r.lastInsertId);
  }

  async function deleteExclusionRule(id: number): Promise<void> {
    await db.execute("DELETE FROM exclusion_rule_stores WHERE rule_id = ?", [id]);
    await db.execute("DELETE FROM exclusion_rules WHERE id = ?", [id]);
  }

  return { listExclusionRules, createExclusionRule, deleteExclusionRule };
}
