import {
  type AiCategoryRule,
  type CategoryRule,
  type ClassificationRepository,
  storeKey,
  type UnclassifiedStore,
} from "@oiko/core";
import type { SqlDriver } from "./driver";
import { chunks, count, placeholders } from "./sql";

export function categoryRuleStore(db: SqlDriver): ClassificationRepository {
  async function listCategoryRules(): Promise<CategoryRule[]> {
    const rows = await db.select<{
      store_key: string;
      store: string;
      kind: CategoryRule["kind"];
      category_id: number | null;
      origin: CategoryRule["origin"];
    }>("SELECT store_key, store, kind, category_id, origin FROM category_rules ORDER BY store, kind");
    return rows.map((r) => ({
      storeKey: r.store_key,
      store: r.store,
      kind: r.kind,
      categoryId: r.category_id,
      origin: r.origin,
    }));
  }

  async function saveAiCategoryRules(rules: readonly AiCategoryRule[]): Promise<void> {
    for (const part of chunks(rules)) {
      await db.execute(
        `INSERT INTO category_rules (store_key, kind, store, category_id, origin)
         VALUES ${placeholders(part.length, 5)}
         ON CONFLICT (store_key, kind) DO UPDATE SET store = excluded.store, category_id = excluded.category_id
         WHERE origin = 'ai'`,
        part.flatMap((r) => [r.storeKey, r.kind, r.store, r.categoryId, "ai"]),
      );
    }
  }

  async function deleteCategoryRule(key: string, kind: CategoryRule["kind"]): Promise<void> {
    await db.execute("DELETE FROM category_rules WHERE store_key = ? AND kind = ?", [key, kind]);
  }

  /** 同じキーになるお店の表記（キーの計算は SQL ではできないため、表記の一覧から選ぶ） */
  async function spellings(key: string, kind: string): Promise<string[]> {
    const rows = await db.select<{ store: string }>(
      "SELECT DISTINCT class_text AS store FROM transactions WHERE kind = ? AND class_text <> ''",
      [kind],
    );
    return rows.map((r) => r.store).filter((s) => storeKey(s) === key);
  }

  async function uncategorizedStores(extra = "") {
    const rows = await db.select<{ store: string; kind: CategoryRule["kind"]; by_item: number }>(
      `SELECT t.class_text AS store, t.kind, MAX(t.by_item) AS by_item FROM transactions t
       WHERE t.category_id IS NULL AND t.class_text <> '' AND t.kind IN ('payment', 'income')${extra}
       GROUP BY t.class_text, t.kind ORDER BY t.class_text, t.kind`,
    );
    return rows.map((r) => ({
      store: r.store,
      kind: r.kind,
      isItem: r.by_item === 1,
      storeKey: storeKey(r.store),
    }));
  }

  async function applyCategoryRules(): Promise<number> {
    const rules = new Map((await listCategoryRules()).map((r) => [`${r.kind}|${r.storeKey}`, r.categoryId]));
    let count = 0;
    for (const s of await uncategorizedStores()) {
      const categoryId = rules.get(`${s.kind}|${s.storeKey}`);
      if (categoryId === undefined || categoryId === null) continue;
      const r = await db.execute(
        "UPDATE transactions SET category_id = ? WHERE category_id IS NULL AND class_text = ? AND kind = ?",
        [categoryId, s.store, s.kind],
      );
      count += r.rowsAffected;
    }
    return count;
  }

  async function fillCategoriesFromHistory(batchId?: number): Promise<number> {
    const target = `category_id IS NULL AND class_text <> '' AND kind IN ('payment', 'income')${
      batchId === undefined ? "" : " AND raw_entry_id IN (SELECT id FROM raw_entries WHERE batch_id = ?)"
    }`;
    const params = batchId === undefined ? [] : [batchId];
    const before = await count(db, `SELECT COUNT(*) AS n FROM transactions WHERE ${target}`, params);
    await db.execute(
      `UPDATE transactions SET category_id = (
         SELECT h.category_id FROM transactions h
         WHERE h.class_text = transactions.class_text AND h.kind = transactions.kind AND h.category_id IS NOT NULL
         GROUP BY h.category_id ORDER BY COUNT(*) DESC, MAX(h.id) DESC LIMIT 1)
       WHERE ${target}`,
      params,
    );
    const after = await count(db, `SELECT COUNT(*) AS n FROM transactions WHERE ${target}`, params);
    return before - after;
  }

  async function listUnclassifiedStores(): Promise<UnclassifiedStore[]> {
    const known = new Set((await listCategoryRules()).map((r) => `${r.kind}|${r.storeKey}`));
    const out = new Map<string, UnclassifiedStore>();
    const notTransfer = ` AND NOT EXISTS (SELECT 1 FROM link_members m JOIN links l ON l.id = m.link_id
      WHERE m.transaction_id = t.id AND l.kind = 'transfer')`;
    for (const s of await uncategorizedStores(notTransfer)) {
      const id = `${s.kind}|${s.storeKey}`;
      if (s.storeKey && !known.has(id) && !out.has(id)) out.set(id, s);
    }
    return [...out.values()];
  }

  async function assignCategory(transactionId: number, categoryId: number | null): Promise<number> {
    const [tx] = await db.select<{ store: string; kind: string }>(
      "SELECT class_text AS store, kind FROM transactions WHERE id = ?",
      [transactionId],
    );
    if (!tx) throw new Error("取引が見つかりません");
    await db.execute("UPDATE transactions SET category_id = ? WHERE id = ?", [categoryId, transactionId]);
    const key = storeKey(tx.store);
    if (!key || (tx.kind !== "payment" && tx.kind !== "income")) return 0;
    if (categoryId === null) {
      await deleteCategoryRule(key, tx.kind);
      return 0;
    }
    const [old] = await db.select<{ category_id: number | null; origin: string }>(
      "SELECT category_id, origin FROM category_rules WHERE store_key = ? AND kind = ?",
      [key, tx.kind],
    );
    await db.execute(
      `INSERT INTO category_rules (store_key, kind, store, category_id, origin) VALUES (?, ?, ?, ?, 'user')
       ON CONFLICT (store_key, kind) DO UPDATE SET category_id = excluded.category_id, origin = 'user'`,
      [key, tx.kind, tx.store, categoryId],
    );
    const replaced = old?.origin === "ai" ? old.category_id : null;
    let count = 0;
    for (const store of await spellings(key, tx.kind)) {
      const r = await db.execute(
        `UPDATE transactions SET category_id = ?
         WHERE id <> ? AND class_text = ? AND kind = ? AND (category_id IS NULL OR category_id = ?)
           AND category_id IS NOT ?`,
        [categoryId, transactionId, store, tx.kind, replaced, categoryId],
      );
      count += r.rowsAffected;
    }
    return count;
  }

  return {
    listCategoryRules,
    saveAiCategoryRules,
    deleteCategoryRule,
    applyCategoryRules,
    fillCategoriesFromHistory,
    listUnclassifiedStores,
    assignCategory,
  };
}
