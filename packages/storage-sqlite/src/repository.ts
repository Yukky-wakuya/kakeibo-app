import {
  type Account,
  type AmountByKey,
  type Category,
  type CategoryUpdate,
  type LedgerRepository,
  type LedgerRow,
  type MonthlySummary,
  type NewCategory,
  type NewPersonRule,
  type NormalizedEntry,
  type Person,
  type PersonRule,
  resolvePerson,
  type TransactionFilter,
  type TransactionPatch,
} from "@oiko/core";
import type { SqlDriver, SqlValue } from "./driver";
import { MIGRATIONS } from "./migrations";

/** 複数行 INSERT 1 文あたりの行数（plugin-sql はプール接続のため、1 文単位で原子的に書く） */
const CHUNK = 200;

const chunks = <T>(items: readonly T[], size = CHUNK): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

const placeholders = (rows: number, cols: number) =>
  Array.from({ length: rows }, () => `(${Array(cols).fill("?").join(",")})`).join(",");

const bool = (v: boolean) => (v ? 1 : 0);

interface TxRow {
  id: number;
  kind: LedgerRow["kind"];
  date: string;
  amount: number;
  from_account: string | null;
  to_account: string | null;
  category_id: number | null;
  category_kind: LedgerRow["categoryKind"];
  category_name: string | null;
  parent_name: string | null;
  item: string;
  memo: string;
  store: string;
  currency: string;
  original_amount: number;
  include_in_totals: number;
  person_id: number | null;
  person_name: string | null;
  person_manual: number;
  payload: string;
  source_kind: string;
}

const TX_SELECT = `
  SELECT t.id, t.kind, t.date, t.amount,
         fa.name AS from_account, ta.name AS to_account,
         t.category_id, c.kind AS category_kind, c.name AS category_name, pc.name AS parent_name,
         t.item, t.memo, t.store, t.currency, t.original_amount, t.include_in_totals,
         t.person_id, p.name AS person_name, t.person_manual,
         r.payload, s.kind AS source_kind
  FROM transactions t
  JOIN raw_entries r ON r.id = t.raw_entry_id
  JOIN sources s ON s.id = r.source_id
  LEFT JOIN accounts fa ON fa.id = t.from_account_id
  LEFT JOIN accounts ta ON ta.id = t.to_account_id
  LEFT JOIN categories c ON c.id = t.category_id
  LEFT JOIN categories pc ON pc.id = c.parent_id
  LEFT JOIN persons p ON p.id = t.person_id`;

function toLedgerRow(r: TxRow): LedgerRow {
  const isSub = r.parent_name !== null;
  return {
    id: r.id,
    kind: r.kind,
    date: r.date,
    amount: r.amount,
    fromAccount: r.from_account,
    toAccount: r.to_account,
    categoryId: r.category_id,
    categoryKind: r.category_kind,
    category: isSub ? r.parent_name : r.category_name,
    subcategory: isSub ? r.category_name : null,
    item: r.item,
    memo: r.memo,
    store: r.store,
    currency: r.currency,
    originalAmount: r.original_amount,
    includeInTotals: r.include_in_totals === 1,
    personId: r.person_id,
    person: r.person_name,
    personManual: r.person_manual === 1,
    payload: JSON.parse(r.payload) as string[],
    sourceKind: r.source_kind,
  };
}

function buildWhere(f: TransactionFilter): { sql: string; params: SqlValue[] } {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (f.from) {
    where.push("t.date >= ?");
    params.push(f.from);
  }
  if (f.to) {
    where.push("t.date <= ?");
    params.push(f.to);
  }
  if (f.accountId !== undefined) {
    where.push("(t.from_account_id = ? OR t.to_account_id = ?)");
    params.push(f.accountId, f.accountId);
  }
  if (f.categoryId !== undefined) {
    where.push("(t.category_id = ? OR c.parent_id = ?)");
    params.push(f.categoryId, f.categoryId);
  }
  if (f.personId === null) where.push("t.person_id IS NULL");
  else if (f.personId !== undefined) {
    where.push("t.person_id = ?");
    params.push(f.personId);
  }
  if (f.keyword?.trim()) {
    const like = `%${f.keyword.trim()}%`;
    where.push(
      "(t.store LIKE ? OR t.item LIKE ? OR t.memo LIKE ? OR c.name LIKE ? OR pc.name LIKE ? OR fa.name LIKE ? OR ta.name LIKE ?)",
    );
    params.push(like, like, like, like, like, like, like);
  }
  return { sql: where.length ? ` WHERE ${where.join(" AND ")}` : "", params };
}

export class SqliteLedgerRepository implements LedgerRepository {
  constructor(private readonly db: SqlDriver) {}

  async migrate(): Promise<void> {
    await this.db.execute("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
    const [row] = await this.db.select<{ v: number | null }>("SELECT MAX(version) AS v FROM schema_version");
    const current = row?.v ?? 0;
    for (let v = current; v < MIGRATIONS.length; v++) {
      const statements = (MIGRATIONS[v] as string)
        .split(/;\s*\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const s of statements) await this.db.execute(s);
      await this.db.execute("INSERT INTO schema_version (version) VALUES (?)", [v + 1]);
    }
  }

  // ---------- 取り込み ----------

  async importEntries(input: {
    sourceKind: string;
    sourceLabel: string;
    fileName: string;
    entries: readonly NormalizedEntry[];
    errorCount: number;
  }) {
    const sourceId = await this.ensureSource(input.sourceKind, input.sourceLabel);
    const batch = await this.db.execute(
      "INSERT INTO import_batches (source_id, file_name, imported_at, error_count) VALUES (?, ?, ?, ?)",
      [sourceId, input.fileName, new Date().toISOString(), input.errorCount],
    );
    const batchId = Number(batch.lastInsertId);

    // 1. 生明細（既にあるものは無視され、新しく入った行だけが返る）
    const inserted = new Map<string, number>();
    for (const part of chunks(input.entries)) {
      const params = part.flatMap((e) => [
        sourceId,
        batchId,
        e.contentKey,
        e.occurrence,
        JSON.stringify(e.payload),
      ]);
      const rows = await this.db.select<{ id: number; content_key: string; occurrence: number }>(
        `INSERT OR IGNORE INTO raw_entries (source_id, batch_id, content_key, occurrence, payload)
         VALUES ${placeholders(part.length, 5)} RETURNING id, content_key, occurrence`,
        params,
      );
      for (const r of rows) inserted.set(`${r.content_key}#${r.occurrence}`, r.id);
    }
    const fresh = input.entries
      .map((e) => ({ e, rawId: inserted.get(`${e.contentKey}#${e.occurrence}`) }))
      .filter((x): x is { e: NormalizedEntry; rawId: number } => x.rawId !== undefined);

    // 2. 口座とカテゴリを自動登録
    const accountIds = await this.ensureAccounts(
      fresh.flatMap(({ e }) => [e.fromAccount, e.toAccount]).filter((n): n is string => n !== null),
    );
    const categoryIds = await this.ensureCategories(fresh.map(({ e }) => e));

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
      ]);
      await this.db.execute(
        `INSERT INTO transactions (raw_entry_id, kind, date, amount, from_account_id, to_account_id, category_id,
           item, memo, store, currency, original_amount, include_in_totals)
         VALUES ${placeholders(part.length, 13)}`,
        params,
      );
    }

    const newCount = fresh.length;
    const existingCount = input.entries.length - newCount;
    await this.db.execute("UPDATE import_batches SET new_count = ?, existing_count = ? WHERE id = ?", [
      newCount,
      existingCount,
      batchId,
    ]);
    return { batchId, newCount, existingCount, errorCount: input.errorCount };
  }

  private async ensureSource(kind: string, label: string): Promise<number> {
    await this.db.execute("INSERT OR IGNORE INTO sources (kind, label) VALUES (?, ?)", [kind, label]);
    const [row] = await this.db.select<{ id: number }>("SELECT id FROM sources WHERE kind = ?", [kind]);
    if (!row) throw new Error(`取込元 ${kind} を登録できませんでした`);
    return row.id;
  }

  private async ensureAccounts(names: readonly string[]): Promise<Map<string, number>> {
    const unique = [...new Set(names)];
    for (const part of chunks(unique)) {
      await this.db.execute(
        `INSERT OR IGNORE INTO accounts (name) VALUES ${placeholders(part.length, 1)}`,
        part,
      );
    }
    const rows = await this.db.select<{ id: number; name: string }>("SELECT id, name FROM accounts");
    return new Map(rows.map((r) => [r.name, r.id]));
  }

  /** カテゴリを登録し、categoryKey → 取引に紐づける id（内訳があれば内訳、なければ大カテゴリ）を返す */
  private async ensureCategories(entries: readonly NormalizedEntry[]): Promise<Map<string, number>> {
    const withCategory = entries.filter((e) => e.categoryKind !== null && e.category !== null);
    const tops = new Map<string, { kind: string; name: string }>();
    for (const e of withCategory)
      tops.set(`${e.categoryKind}|${e.category}`, {
        kind: e.categoryKind as string,
        name: e.category as string,
      });
    await this.insertCategories([...tops.values()].map((t) => ({ kind: t.kind, parentId: 0, name: t.name })));
    const all1 = await this.categoryIndex();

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
    await this.insertCategories([...subs.values()]);
    const all2 = await this.categoryIndex();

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

  private async insertCategories(items: readonly { kind: string; parentId: number; name: string }[]) {
    for (const part of chunks(items)) {
      const [max] = await this.db.select<{ m: number | null }>("SELECT MAX(sort_order) AS m FROM categories");
      let order = (max?.m ?? 0) + 1;
      await this.db.execute(
        `INSERT OR IGNORE INTO categories (kind, parent_id, name, sort_order) VALUES ${placeholders(part.length, 4)}`,
        part.flatMap((c) => [c.kind, c.parentId === 0 ? null : c.parentId, c.name, order++]),
      );
    }
  }

  private async categoryIndex(): Promise<Map<string, number>> {
    const rows = await this.db.select<{ id: number; kind: string; parent_id: number | null; name: string }>(
      "SELECT id, kind, parent_id, name FROM categories",
    );
    return new Map(rows.map((r) => [`${r.kind}|${r.parent_id ?? 0}|${r.name}`, r.id]));
  }

  // ---------- 閲覧 ----------

  async listTransactions(filter: TransactionFilter): Promise<LedgerRow[]> {
    const { sql, params } = buildWhere(filter);
    const order = filter.sort === "import-order" ? "t.id ASC" : "t.date DESC, t.id DESC";
    const limit =
      filter.limit !== undefined
        ? ` LIMIT ${Math.trunc(filter.limit)} OFFSET ${Math.trunc(filter.offset ?? 0)}`
        : "";
    const rows = await this.db.select<TxRow>(`${TX_SELECT}${sql} ORDER BY ${order}${limit}`, params);
    return rows.map(toLedgerRow);
  }

  async countTransactions(filter: TransactionFilter): Promise<number> {
    const { sql, params } = buildWhere(filter);
    const [row] = await this.db.select<{ n: number }>(
      `SELECT COUNT(*) AS n FROM transactions t
       LEFT JOIN accounts fa ON fa.id = t.from_account_id
       LEFT JOIN accounts ta ON ta.id = t.to_account_id
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN categories pc ON pc.id = c.parent_id${sql}`,
      params,
    );
    return row?.n ?? 0;
  }

  async updateTransaction(id: number, patch: TransactionPatch): Promise<void> {
    const sets: string[] = [];
    const params: SqlValue[] = [];
    if (patch.categoryId !== undefined) {
      sets.push("category_id = ?");
      params.push(patch.categoryId);
    }
    if (patch.personId !== undefined) {
      sets.push("person_id = ?", "person_manual = 1");
      params.push(patch.personId);
    }
    if (patch.resetPersonToRules) sets.push("person_manual = 0");
    if (patch.includeInTotals !== undefined) {
      sets.push("include_in_totals = ?");
      params.push(bool(patch.includeInTotals));
    }
    if (patch.memo !== undefined) {
      sets.push("memo = ?");
      params.push(patch.memo);
    }
    if (sets.length === 0) return;
    await this.db.execute(`UPDATE transactions SET ${sets.join(", ")} WHERE id = ?`, [...params, id]);
    // カテゴリ・メモの変更や手動解除はルールの結果に影響する
    if (patch.resetPersonToRules || patch.categoryId !== undefined || patch.memo !== undefined) {
      await this.applyPersonRules();
    }
  }

  async listMonths(): Promise<string[]> {
    const rows = await this.db.select<{ m: string }>(
      "SELECT DISTINCT substr(date, 1, 7) AS m FROM transactions ORDER BY m DESC",
    );
    return rows.map((r) => r.m);
  }

  async monthlySummary(month: string): Promise<MonthlySummary> {
    const base = `FROM transactions t
      LEFT JOIN categories c ON c.id = t.category_id
      LEFT JOIN categories pc ON pc.id = c.parent_id
      LEFT JOIN persons p ON p.id = t.person_id
      WHERE t.include_in_totals = 1 AND substr(t.date, 1, 7) = ?`;
    const [totals] = await this.db.select<{ income: number | null; expense: number | null }>(
      `SELECT SUM(CASE WHEN t.kind = 'income' THEN t.amount END) AS income,
              SUM(CASE WHEN t.kind = 'payment' THEN t.amount END) AS expense ${base}`,
      [month],
    );
    const group = async (idExpr: string, nameExpr: string): Promise<AmountByKey[]> => {
      const rows = await this.db.select<{ id: number | null; name: string | null; amount: number }>(
        `SELECT ${idExpr} AS id, ${nameExpr} AS name, SUM(t.amount) AS amount ${base} AND t.kind = 'payment'
         GROUP BY ${idExpr} ORDER BY amount DESC`,
        [month],
      );
      return rows.map((r) => ({ id: r.id, key: r.name ?? "未設定", amount: r.amount }));
    };
    const income = totals?.income ?? 0;
    const expense = totals?.expense ?? 0;
    return {
      month,
      income,
      expense,
      balance: income - expense,
      expenseByCategory: await group("COALESCE(pc.id, c.id)", "COALESCE(pc.name, c.name)"),
      expenseBySubcategory: await group(
        "c.id",
        "CASE WHEN pc.id IS NULL THEN c.name ELSE pc.name || ' / ' || c.name END",
      ),
      expenseByPerson: await group("t.person_id", "p.name"),
    };
  }

  async listAccounts(): Promise<Account[]> {
    return this.db.select<Account>("SELECT id, name FROM accounts ORDER BY name");
  }

  // ---------- カテゴリ ----------

  async listCategories(): Promise<Category[]> {
    const rows = await this.db.select<{
      id: number;
      kind: Category["kind"];
      parent_id: number | null;
      name: string;
      sort_order: number;
      hidden: number;
    }>("SELECT id, kind, parent_id, name, sort_order, hidden FROM categories ORDER BY sort_order, id");
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      parentId: r.parent_id,
      name: r.name,
      sortOrder: r.sort_order,
      hidden: r.hidden === 1,
    }));
  }

  async createCategory(input: NewCategory): Promise<number> {
    const name = input.name.trim();
    if (!name) throw new Error("カテゴリ名を入力してください");
    if (input.parentId !== null) {
      const [parent] = await this.db.select<{ kind: string; parent_id: number | null }>(
        "SELECT kind, parent_id FROM categories WHERE id = ?",
        [input.parentId],
      );
      if (!parent || parent.parent_id !== null || parent.kind !== input.kind) {
        throw new Error("内訳は同じ種類の大カテゴリの下にのみ作成できます");
      }
    }
    const [dup] = await this.db.select<{ id: number }>(
      "SELECT id FROM categories WHERE kind = ? AND COALESCE(parent_id, 0) = ? AND name = ?",
      [input.kind, input.parentId ?? 0, name],
    );
    if (dup) throw new Error(`「${name}」は既にあります`);
    const [max] = await this.db.select<{ m: number | null }>("SELECT MAX(sort_order) AS m FROM categories");
    const r = await this.db.execute(
      "INSERT INTO categories (kind, parent_id, name, sort_order) VALUES (?, ?, ?, ?)",
      [input.kind, input.parentId, name, (max?.m ?? 0) + 1],
    );
    return Number(r.lastInsertId);
  }

  async updateCategory(id: number, update: CategoryUpdate): Promise<void> {
    if (update.name !== undefined) {
      const name = update.name.trim();
      if (!name) throw new Error("カテゴリ名を入力してください");
      const [dup] = await this.db.select<{ id: number }>(
        `SELECT o.id FROM categories o JOIN categories me ON me.id = ?
         WHERE o.id <> me.id AND o.kind = me.kind AND COALESCE(o.parent_id, 0) = COALESCE(me.parent_id, 0) AND o.name = ?`,
        [id, name],
      );
      if (dup) throw new Error(`「${name}」は既にあります`);
      await this.db.execute("UPDATE categories SET name = ? WHERE id = ?", [name, id]);
    }
    if (update.sortOrder !== undefined) {
      await this.db.execute("UPDATE categories SET sort_order = ? WHERE id = ?", [update.sortOrder, id]);
    }
    if (update.hidden !== undefined) {
      await this.db.execute("UPDATE categories SET hidden = ? WHERE id = ?", [bool(update.hidden), id]);
    }
    if (update.name !== undefined) await this.applyPersonRules();
  }

  async deleteCategory(id: number, moveToId?: number): Promise<void> {
    const ids = [
      id,
      ...(await this.db.select<{ id: number }>("SELECT id FROM categories WHERE parent_id = ?", [id])).map(
        (r) => r.id,
      ),
    ];
    const marks = ids.map(() => "?").join(",");
    const [used] = await this.db.select<{ n: number }>(
      `SELECT COUNT(*) AS n FROM transactions WHERE category_id IN (${marks})`,
      ids,
    );
    if ((used?.n ?? 0) > 0) {
      if (moveToId === undefined) throw new Error("取引が紐づいているため、移動先のカテゴリを選んでください");
      if (ids.includes(moveToId)) throw new Error("削除するカテゴリ自身やその内訳には移動できません");
      await this.db.execute(`UPDATE transactions SET category_id = ? WHERE category_id IN (${marks})`, [
        moveToId,
        ...ids,
      ]);
    }
    await this.db.execute(`DELETE FROM categories WHERE parent_id = ?`, [id]);
    await this.db.execute(`DELETE FROM categories WHERE id = ?`, [id]);
    if ((used?.n ?? 0) > 0) await this.applyPersonRules();
  }

  // ---------- 負担者 ----------

  async listPersons(): Promise<Person[]> {
    const rows = await this.db.select<{ id: number; name: string; sort_order: number }>(
      "SELECT id, name, sort_order FROM persons ORDER BY sort_order, id",
    );
    return rows.map((r) => ({ id: r.id, name: r.name, sortOrder: r.sort_order }));
  }

  async createPerson(name: string): Promise<number> {
    const n = name.trim();
    if (!n) throw new Error("名前を入力してください");
    const [dup] = await this.db.select<{ id: number }>("SELECT id FROM persons WHERE name = ?", [n]);
    if (dup) throw new Error(`「${n}」は既にいます`);
    const [max] = await this.db.select<{ m: number | null }>("SELECT MAX(sort_order) AS m FROM persons");
    const r = await this.db.execute("INSERT INTO persons (name, sort_order) VALUES (?, ?)", [
      n,
      (max?.m ?? 0) + 1,
    ]);
    return Number(r.lastInsertId);
  }

  async renamePerson(id: number, name: string): Promise<void> {
    const n = name.trim();
    if (!n) throw new Error("名前を入力してください");
    const [dup] = await this.db.select<{ id: number }>("SELECT id FROM persons WHERE name = ? AND id <> ?", [
      n,
      id,
    ]);
    if (dup) throw new Error(`「${n}」は既にいます`);
    await this.db.execute("UPDATE persons SET name = ? WHERE id = ?", [n, id]);
  }

  async deletePerson(id: number): Promise<void> {
    await this.db.execute("DELETE FROM person_rules WHERE person_id = ?", [id]);
    await this.db.execute("UPDATE transactions SET person_id = NULL, person_manual = 0 WHERE person_id = ?", [
      id,
    ]);
    await this.db.execute("DELETE FROM persons WHERE id = ?", [id]);
    await this.applyPersonRules();
  }

  // ---------- 負担者ルール ----------

  async listPersonRules(): Promise<PersonRule[]> {
    const rows = await this.db.select<{
      id: number;
      field: PersonRule["field"];
      match: PersonRule["match"];
      pattern: string;
      person_id: number;
      priority: number;
    }>("SELECT id, field, match, pattern, person_id, priority FROM person_rules ORDER BY priority, id");
    return rows.map((r) => ({
      id: r.id,
      field: r.field,
      match: r.match,
      pattern: r.pattern,
      personId: r.person_id,
      priority: r.priority,
    }));
  }

  async createPersonRule(rule: NewPersonRule): Promise<number> {
    if (!rule.pattern.trim()) throw new Error("条件の文字列を入力してください");
    const [max] = await this.db.select<{ m: number | null }>("SELECT MAX(priority) AS m FROM person_rules");
    const r = await this.db.execute(
      "INSERT INTO person_rules (field, match, pattern, person_id, priority) VALUES (?, ?, ?, ?, ?)",
      [rule.field, rule.match, rule.pattern.trim(), rule.personId, (max?.m ?? 0) + 1],
    );
    await this.applyPersonRules();
    return Number(r.lastInsertId);
  }

  async updatePersonRule(id: number, rule: NewPersonRule): Promise<void> {
    if (!rule.pattern.trim()) throw new Error("条件の文字列を入力してください");
    await this.db.execute(
      "UPDATE person_rules SET field = ?, match = ?, pattern = ?, person_id = ? WHERE id = ?",
      [rule.field, rule.match, rule.pattern.trim(), rule.personId, id],
    );
    await this.applyPersonRules();
  }

  async deletePersonRule(id: number): Promise<void> {
    await this.db.execute("DELETE FROM person_rules WHERE id = ?", [id]);
    await this.applyPersonRules();
  }

  async reorderPersonRules(ids: readonly number[]): Promise<void> {
    for (const [i, id] of ids.entries()) {
      await this.db.execute("UPDATE person_rules SET priority = ? WHERE id = ?", [i + 1, id]);
    }
    await this.applyPersonRules();
  }

  async applyPersonRules(): Promise<number> {
    const rules = await this.listPersonRules();
    const rows = await this.db.select<{
      id: number;
      person_id: number | null;
      from_account: string | null;
      to_account: string | null;
      store: string;
      memo: string;
      item: string;
      category_name: string | null;
      parent_name: string | null;
    }>(
      `SELECT t.id, t.person_id, fa.name AS from_account, ta.name AS to_account, t.store, t.memo, t.item,
              c.name AS category_name, pc.name AS parent_name
       FROM transactions t
       LEFT JOIN accounts fa ON fa.id = t.from_account_id
       LEFT JOIN accounts ta ON ta.id = t.to_account_id
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN categories pc ON pc.id = c.parent_id
       WHERE t.person_manual = 0`,
    );
    const changes: [number, number | null][] = [];
    for (const r of rows) {
      const isSub = r.parent_name !== null;
      const personId = resolvePerson(rules, {
        fromAccount: r.from_account,
        toAccount: r.to_account,
        store: r.store,
        memo: r.memo,
        item: r.item,
        category: isSub ? r.parent_name : r.category_name,
        subcategory: isSub ? r.category_name : null,
      });
      if (personId !== r.person_id) changes.push([r.id, personId]);
    }
    for (const part of chunks(changes, 400)) {
      await this.db.execute(
        `UPDATE transactions SET person_id = CASE id ${part.map(() => "WHEN ? THEN ?").join(" ")} END
         WHERE id IN (${part.map(() => "?").join(",")})`,
        [...part.flat(), ...part.map(([id]) => id)],
      );
    }
    return changes.length;
  }
}

function categoryKey(e: NormalizedEntry): string {
  return `${e.categoryKind}|${e.category}|${e.subcategory}`;
}
