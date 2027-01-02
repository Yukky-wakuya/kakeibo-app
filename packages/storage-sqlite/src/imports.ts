import {
  type ImportRepository,
  MANUAL_SOURCE_KIND,
  type NormalizedEntry,
  type StoredDefinition,
} from "@oiko/core";
import type { SqlDriver } from "./driver";
import { refreshExclusionStores } from "./exclusions";
import { bool, chunks, placeholders } from "./sql";

const categoryKey = (e: NormalizedEntry) => `${e.categoryKind}|${e.category}|${e.subcategory}`;

export function importStore(db: SqlDriver): ImportRepository {
  async function ensureSource(kind: string, label: string): Promise<number> {
    await db.execute("INSERT OR IGNORE INTO sources (kind, label) VALUES (?, ?)", [kind, label]);
    const [row] = await db.select<{ id: number }>("SELECT id FROM sources WHERE kind = ?", [kind]);
    if (!row) throw new Error(`取込元 ${kind} を登録できませんでした`);
    return row.id;
  }

  async function ensureAccounts(names: readonly string[]): Promise<Map<string, number>> {
    const unique = [...new Set(names)];
    for (const part of chunks(unique)) {
      await db.execute(`INSERT OR IGNORE INTO accounts (name) VALUES ${placeholders(part.length, 1)}`, part);
    }
    const rows = await db.select<{ id: number; name: string }>("SELECT id, name FROM accounts");
    return new Map(rows.map((r) => [r.name, r.id]));
  }

  async function categoryIndex(): Promise<Map<string, number>> {
    const rows = await db.select<{ id: number; kind: string; parent_id: number | null; name: string }>(
      "SELECT id, kind, parent_id, name FROM categories",
    );
    return new Map(rows.map((r) => [`${r.kind}|${r.parent_id ?? 0}|${r.name}`, r.id]));
  }

  async function insertCategories(items: readonly { kind: string; parentId: number; name: string }[]) {
    for (const part of chunks(items)) {
      const [max] = await db.select<{ m: number | null }>("SELECT MAX(sort_order) AS m FROM categories");
      let order = (max?.m ?? 0) + 1;
      await db.execute(
        `INSERT OR IGNORE INTO categories (kind, parent_id, name, sort_order) VALUES ${placeholders(part.length, 4)}`,
        part.flatMap((c) => [c.kind, c.parentId === 0 ? null : c.parentId, c.name, order++]),
      );
    }
  }

  /** カテゴリを登録し、categoryKey → 取引に紐づける id（内訳があれば内訳、なければ大カテゴリ）を返す */
  async function ensureCategories(entries: readonly NormalizedEntry[]): Promise<Map<string, number>> {
    const withCategory = entries.filter((e) => e.categoryKind !== null && e.category !== null);
    const tops = new Map<string, { kind: string; name: string }>();
    for (const e of withCategory)
      tops.set(`${e.categoryKind}|${e.category}`, {
        kind: e.categoryKind as string,
        name: e.category as string,
      });
    await insertCategories([...tops.values()].map((t) => ({ kind: t.kind, parentId: 0, name: t.name })));
    const all1 = await categoryIndex();

    const subs = new Map<string, { kind: string; parentId: number; name: string }>();
    for (const e of withCategory) {
      if (e.subcategory === null) continue;
      const parentId = all1.get(`${e.categoryKind}|0|${e.category}`);
      if (parentId !== undefined)
        subs.set(`${parentId}|${e.subcategory}`, {
          kind: e.categoryKind as string,
          parentId,
          name: e.subcategory,
        });
    }
    await insertCategories([...subs.values()]);
    const all2 = await categoryIndex();

    const result = new Map<string, number>();
    for (const e of withCategory) {
      const topId = all2.get(`${e.categoryKind}|0|${e.category}`);
      if (topId === undefined) continue;
      const subId =
        e.subcategory === null ? undefined : all2.get(`${e.categoryKind}|${topId}|${e.subcategory}`);
      result.set(categoryKey(e), subId ?? topId);
    }
    return result;
  }

  async function importEntries(input: {
    sourceKind: string;
    sourceLabel: string;
    fileName: string;
    entries: readonly NormalizedEntry[];
    errorCount: number;
  }) {
    const sourceId = await ensureSource(input.sourceKind, input.sourceLabel);
    const batch = await db.execute(
      "INSERT INTO import_batches (source_id, file_name, imported_at, error_count) VALUES (?, ?, ?, ?)",
      [sourceId, input.fileName, new Date().toISOString(), input.errorCount],
    );
    const batchId = Number(batch.lastInsertId);

    // 1. 生明細（既にあるものは無視される）
    for (const part of chunks(input.entries)) {
      const params = part.flatMap((e) => [
        sourceId,
        batchId,
        e.contentKey,
        e.occurrence,
        JSON.stringify(e.payload),
      ]);
      await db.execute(
        `INSERT OR IGNORE INTO raw_entries (source_id, batch_id, content_key, occurrence, payload)
         VALUES ${placeholders(part.length, 5)}`,
        params,
      );
    }
    // まだ取引のない生明細が新しい明細。前回の取り込みが途中で止まって残ったものも、ここで取引にする
    const pending = await db.select<{ id: number; content_key: string; occurrence: number }>(
      `SELECT r.id, r.content_key, r.occurrence FROM raw_entries r
       LEFT JOIN transactions t ON t.raw_entry_id = r.id WHERE r.source_id = ? AND t.id IS NULL`,
      [sourceId],
    );
    const inserted = new Map(pending.map((r) => [`${r.content_key}#${r.occurrence}`, r.id]));
    const fresh = input.entries
      .map((e) => ({ e, rawId: inserted.get(`${e.contentKey}#${e.occurrence}`) }))
      .filter((x): x is { e: NormalizedEntry; rawId: number } => x.rawId !== undefined);

    // 2. 口座とカテゴリを自動登録
    const accountIds = await ensureAccounts(
      fresh.flatMap(({ e }) => [e.fromAccount, e.toAccount]).filter((n): n is string => n !== null),
    );
    const categoryIds = await ensureCategories(fresh.map(({ e }) => e));

    // 3. 取引
    for (const part of chunks(fresh)) {
      const params = part.flatMap(({ e, rawId }) => [
        rawId,
        e.kind,
        e.date,
        e.amount,
        e.fromAccount === null ? null : (accountIds.get(e.fromAccount) ?? null),
        e.toAccount === null ? null : (accountIds.get(e.toAccount) ?? null),
        categoryIds.get(categoryKey(e)) ?? null,
        e.item,
        e.memo,
        e.store,
        e.currency,
        e.originalAmount,
        bool(e.includeInTotals),
        bool(e.classifyByItem ?? false),
      ]);
      await db.execute(
        `INSERT INTO transactions (raw_entry_id, kind, date, amount, from_account_id, to_account_id, category_id,
           item, memo, store, currency, original_amount, include_in_totals, by_item)
         VALUES ${placeholders(part.length, 14)}`,
        params,
      );
    }

    await refreshExclusionStores(db);

    const newCount = fresh.length;
    const existingCount = input.entries.length - newCount;
    await db.execute("UPDATE import_batches SET new_count = ?, existing_count = ? WHERE id = ?", [
      newCount,
      existingCount,
      batchId,
    ]);
    return { batchId, newCount, existingCount, errorCount: input.errorCount };
  }

  async function findImportedKeys(sourceKind: string, contentKeys: readonly string[]): Promise<string[]> {
    const found: string[] = [];
    for (const part of chunks([...new Set(contentKeys)])) {
      const rows = await db.select<{ k: string }>(
        `SELECT DISTINCT r.content_key AS k FROM raw_entries r
         JOIN sources s ON s.id = r.source_id
         JOIN transactions t ON t.raw_entry_id = r.id
         WHERE s.kind = ? AND r.content_key IN (${part.map(() => "?").join(",")})`,
        [sourceKind, ...part],
      );
      found.push(...rows.map((r) => r.k));
    }
    return found;
  }

  async function lastImportAt(): Promise<string | null> {
    const [row] = await db.select<{ at: string | null }>(
      `SELECT MAX(b.imported_at) AS at FROM import_batches b JOIN sources s ON s.id = b.source_id
       WHERE b.new_count > 0 AND s.kind <> ?`,
      [MANUAL_SOURCE_KIND],
    );
    return row?.at ?? null;
  }

  async function listImportDefinitions(): Promise<StoredDefinition[]> {
    return db.select<StoredDefinition>("SELECT id, name, body FROM import_definitions ORDER BY name, id");
  }

  async function saveImportDefinition(d: StoredDefinition): Promise<void> {
    await db.execute(
      `INSERT INTO import_definitions (id, name, body) VALUES (?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, body = excluded.body`,
      [d.id, d.name, d.body],
    );
  }

  async function deleteImportDefinition(id: string): Promise<void> {
    await db.execute("DELETE FROM import_definitions WHERE id = ?", [id]);
  }

  return {
    importEntries,
    findImportedKeys,
    lastImportAt,
    listImportDefinitions,
    saveImportDefinition,
    deleteImportDefinition,
  };
}
