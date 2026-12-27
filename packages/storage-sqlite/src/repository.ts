import type {
  Account,
  AccountBalance,
  AccountUsage,
  AiCategoryRule,
  AmountByKey,
  Category,
  CategoryRule,
  CategoryUpdate,
  LedgerRepository,
  LedgerRow,
  Link,
  LinkKind,
  MonthlySummary,
  NewCategory,
  NewLink,
  NewReconcileRule,
  NewTransferRule,
  NormalizedEntry,
  PeriodSummary,
  ReconcileRule,
  StoredDefinition,
  TransactionFilter,
  TransactionPatch,
  TransferRule,
  UnclassifiedStore,
} from "@oiko/core";
import { MANUAL_SOURCE_KIND, storeKey } from "@oiko/core";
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
  payload: string;
  source_kind: string;
  source_label: string;
  link_id: number | null;
  link_kind: LinkKind | null;
  link_role: string | null;
  link_counted_role: string | null;
}

const TX_SELECT = `
  SELECT t.id, t.kind, t.date, t.amount,
         fa.name AS from_account, ta.name AS to_account,
         t.category_id, c.kind AS category_kind, c.name AS category_name, pc.name AS parent_name,
         t.item, t.memo, t.store, t.currency, t.original_amount, t.include_in_totals,
         r.payload, s.kind AS source_kind, s.label AS source_label,
         l.id AS link_id, l.kind AS link_kind, lm.role AS link_role, l.counted_role AS link_counted_role
  FROM transactions t
  JOIN raw_entries r ON r.id = t.raw_entry_id
  JOIN sources s ON s.id = r.source_id
  LEFT JOIN accounts fa ON fa.id = t.from_account_id
  LEFT JOIN accounts ta ON ta.id = t.to_account_id
  LEFT JOIN categories c ON c.id = t.category_id
  LEFT JOIN categories pc ON pc.id = c.parent_id
  LEFT JOIN link_members lm ON lm.transaction_id = t.id
  LEFT JOIN links l ON l.id = lm.link_id`;

/** 組の中で集計に使わない側の取引を除く条件 */
const NOT_SUPPRESSED = `NOT EXISTS (
  SELECT 1 FROM link_members sm JOIN links sl ON sl.id = sm.link_id
  WHERE sm.transaction_id = t.id AND sm.role <> sl.counted_role)`;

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
    payload: JSON.parse(r.payload) as string[],
    sourceKind: r.source_kind,
    sourceLabel: r.source_label,
    link:
      r.link_id === null
        ? null
        : {
            id: r.link_id,
            kind: r.link_kind as LinkKind,
            role: r.link_role as string,
            counted: r.link_role === r.link_counted_role,
          },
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
  }

  async listMonths(): Promise<string[]> {
    const rows = await this.db.select<{ m: string }>(
      "SELECT DISTINCT substr(date, 1, 7) AS m FROM transactions ORDER BY m DESC",
    );
    return rows.map((r) => r.m);
  }

  async lastImportAt(): Promise<string | null> {
    const [row] = await this.db.select<{ at: string | null }>(
      `SELECT MAX(b.imported_at) AS at FROM import_batches b JOIN sources s ON s.id = b.source_id
       WHERE b.new_count > 0 AND s.kind <> ?`,
      [MANUAL_SOURCE_KIND],
    );
    return row?.at ?? null;
  }

  async monthlySummary(month: string): Promise<MonthlySummary> {
    return { month, ...(await this.periodSummary(`${month}-01`, `${month}-31`)) };
  }

  async periodSummary(from: string, to: string): Promise<PeriodSummary> {
    const base = `FROM transactions t
      LEFT JOIN categories c ON c.id = t.category_id
      LEFT JOIN categories pc ON pc.id = c.parent_id
      WHERE t.include_in_totals = 1 AND ${NOT_SUPPRESSED} AND t.date BETWEEN ? AND ?`;
    const [totals] = await this.db.select<{ income: number | null; expense: number | null }>(
      `SELECT SUM(CASE WHEN t.kind = 'income' THEN t.amount END) AS income,
              SUM(CASE WHEN t.kind = 'payment' THEN t.amount END) AS expense ${base}`,
      [from, to],
    );
    const group = async (idExpr: string, nameExpr: string): Promise<AmountByKey[]> => {
      const rows = await this.db.select<{ id: number | null; name: string | null; amount: number }>(
        `SELECT ${idExpr} AS id, ${nameExpr} AS name, SUM(t.amount) AS amount ${base} AND t.kind = 'payment'
         GROUP BY ${idExpr} ORDER BY amount DESC`,
        [from, to],
      );
      return rows.map((r) => ({ id: r.id, key: r.name ?? "未設定", amount: r.amount }));
    };
    const income = totals?.income ?? 0;
    const expense = totals?.expense ?? 0;
    return {
      income,
      expense,
      balance: income - expense,
      expenseByCategory: await group("COALESCE(pc.id, c.id)", "COALESCE(pc.name, c.name)"),
      expenseBySubcategory: await group(
        "c.id",
        "CASE WHEN pc.id IS NULL THEN c.name ELSE pc.name || ' / ' || c.name END",
      ),
    };
  }

  async listAccounts(): Promise<Account[]> {
    return this.db.select<Account>("SELECT id, name FROM accounts ORDER BY name");
  }

  async createAccount(input: string): Promise<number> {
    const name = input.trim();
    if (!name) throw new Error("口座名を入力してください");
    const [dup] = await this.db.select<{ id: number }>("SELECT id FROM accounts WHERE name = ?", [name]);
    if (dup) throw new Error(`口座「${name}」は既にあります`);
    const r = await this.db.execute("INSERT INTO accounts (name) VALUES (?)", [name]);
    if (r.lastInsertId !== undefined) return r.lastInsertId;
    const [row] = await this.db.select<{ id: number }>("SELECT id FROM accounts WHERE name = ?", [name]);
    return row?.id as number;
  }

  async accountUsage(id: number): Promise<AccountUsage> {
    const [t] = await this.db.select<{ n: number }>(
      "SELECT COUNT(*) AS n FROM transactions WHERE from_account_id = ? OR to_account_id = ?",
      [id, id],
    );
    const [r] = await this.db.select<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM reconcile_rules WHERE detail_account_id = ? OR charge_account_id = ?)
            + (SELECT COUNT(*) FROM transfer_rules WHERE account_id = ?) AS n`,
      [id, id, id],
    );
    return { transactions: t?.n ?? 0, rules: r?.n ?? 0 };
  }

  async deleteAccount(id: number, moveToId?: number): Promise<void> {
    const usage = await this.accountUsage(id);
    if (usage.transactions + usage.rules > 0) {
      if (moveToId === undefined)
        throw new Error("取引やルールで使われているため、移動先の口座を選んでください");
      if (moveToId === id) throw new Error("削除する口座自身には移動できません");
      const [target] = await this.db.select<{ id: number }>("SELECT id FROM accounts WHERE id = ?", [
        moveToId,
      ]);
      if (!target) throw new Error("移動先の口座が見つかりません");
      for (const [table, column] of [
        ["transactions", "from_account_id"],
        ["transactions", "to_account_id"],
        ["reconcile_rules", "detail_account_id"],
        ["reconcile_rules", "charge_account_id"],
        ["transfer_rules", "account_id"],
      ] as const) {
        await this.db.execute(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`, [moveToId, id]);
      }
    }
    await this.db.execute("DELETE FROM account_balances WHERE account_id = ?", [id]);
    await this.db.execute("DELETE FROM accounts WHERE id = ?", [id]);
  }

  async listAccountBalances(): Promise<AccountBalance[]> {
    // 入金先なら +、支払元なら −。重複の組で集計に使わない側は同じお金の動きなので数えない
    const rows = await this.db.select<{
      id: number;
      name: string;
      as_of: string | null;
      amount: number | null;
      delta: number | null;
    }>(
      `SELECT a.id, a.name, b.as_of, b.amount,
              (SELECT SUM(CASE WHEN t.to_account_id = a.id THEN t.amount ELSE 0 END)
                    - SUM(CASE WHEN t.from_account_id = a.id THEN t.amount ELSE 0 END)
               FROM transactions t
               WHERE (t.from_account_id = a.id OR t.to_account_id = a.id) AND t.date > b.as_of
                 AND NOT EXISTS (
                   SELECT 1 FROM link_members sm JOIN links sl ON sl.id = sm.link_id
                   WHERE sm.transaction_id = t.id AND sl.kind = 'duplicate' AND sm.role <> sl.counted_role)
              ) AS delta
       FROM accounts a LEFT JOIN account_balances b ON b.account_id = a.id
       ORDER BY a.name`,
    );
    return rows.map((r) => ({
      accountId: r.id,
      name: r.name,
      asOf: r.as_of,
      baseAmount: r.amount,
      balance: r.amount === null ? null : r.amount + (r.delta ?? 0),
    }));
  }

  async setAccountBalance(accountId: number, asOf: string, amount: number): Promise<void> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new Error(`日付「${asOf}」を解釈できません`);
    if (!Number.isSafeInteger(amount)) throw new Error("残高は整数（円）で入力してください");
    await this.db.execute(
      `INSERT INTO account_balances (account_id, as_of, amount) VALUES (?, ?, ?)
       ON CONFLICT (account_id) DO UPDATE SET as_of = excluded.as_of, amount = excluded.amount`,
      [accountId, asOf, amount],
    );
  }

  async clearAccountBalance(accountId: number): Promise<void> {
    await this.db.execute("DELETE FROM account_balances WHERE account_id = ?", [accountId]);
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
      color: string | null;
      icon: string | null;
      budget: number | null;
    }>(
      "SELECT id, kind, parent_id, name, sort_order, hidden, color, icon, budget FROM categories ORDER BY sort_order, id",
    );
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      parentId: r.parent_id,
      name: r.name,
      sortOrder: r.sort_order,
      hidden: r.hidden === 1,
      color: r.color,
      icon: r.icon,
      budget: r.budget,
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
    if (update.color !== undefined || update.icon !== undefined) {
      const [cat] = await this.db.select<{ parent_id: number | null }>(
        "SELECT parent_id FROM categories WHERE id = ?",
        [id],
      );
      if (!cat) throw new Error("カテゴリが見つかりません");
      if (cat.parent_id !== null) throw new Error("色とアイコンは大カテゴリにだけ設定できます");
    }
    if (update.budget !== undefined) {
      if (update.budget !== null) {
        if (!Number.isSafeInteger(update.budget) || update.budget < 1)
          throw new Error("予算は 1 円以上の整数で入力してください");
        const [cat] = await this.db.select<{ kind: string; parent_id: number | null }>(
          "SELECT kind, parent_id FROM categories WHERE id = ?",
          [id],
        );
        if (cat?.kind !== "expense" || cat.parent_id !== null)
          throw new Error("予算は支出の大カテゴリにだけ設定できます");
      }
      await this.db.execute("UPDATE categories SET budget = ? WHERE id = ?", [update.budget, id]);
    }
    if (update.color !== undefined) {
      const color = update.color === null ? null : update.color.trim().toLowerCase();
      if (color !== null && !/^#[0-9a-f]{6}$/.test(color))
        throw new Error("色は #rrggbb の形式で指定してください");
      await this.db.execute("UPDATE categories SET color = ? WHERE id = ?", [color, id]);
    }
    if (update.icon !== undefined) {
      const icon = update.icon === null ? "" : update.icon.trim();
      if ([...icon].length > 8) throw new Error("アイコンは絵文字 1 つ（8 文字まで）にしてください");
      await this.db.execute("UPDATE categories SET icon = ? WHERE id = ?", [icon === "" ? null : icon, id]);
    }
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
    if (moveToId === undefined)
      await this.db.execute(`DELETE FROM category_rules WHERE category_id IN (${marks})`, ids);
    else
      await this.db.execute(`UPDATE category_rules SET category_id = ? WHERE category_id IN (${marks})`, [
        moveToId,
        ...ids,
      ]);
    await this.db.execute(`DELETE FROM categories WHERE parent_id = ?`, [id]);
    await this.db.execute(`DELETE FROM categories WHERE id = ?`, [id]);
  }

  // ---------- 照合ルール ----------

  async listReconcileRules(): Promise<ReconcileRule[]> {
    const rows = await this.db.select<{
      id: number;
      name: string;
      detail_account_id: number;
      charge_account_id: number;
      charge_store_pattern: string;
      window_days: number;
      prefer: ReconcileRule["prefer"];
    }>("SELECT * FROM reconcile_rules ORDER BY id");
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      detailAccountId: r.detail_account_id,
      chargeAccountId: r.charge_account_id,
      chargeStorePattern: r.charge_store_pattern,
      windowDays: r.window_days,
      prefer: r.prefer,
    }));
  }

  private validateRule(rule: NewReconcileRule): NewReconcileRule {
    const name = rule.name.trim();
    if (!name) throw new Error("ルールの名前を入力してください");
    if (rule.detailAccountId === rule.chargeAccountId)
      throw new Error("明細側と請求側には別の口座を選んでください");
    if (!Number.isInteger(rule.windowDays) || rule.windowDays < 0 || rule.windowDays > 60) {
      throw new Error("許容日数は 0〜60 の整数で入力してください");
    }
    return { ...rule, name, chargeStorePattern: rule.chargeStorePattern.trim() };
  }

  async createReconcileRule(input: NewReconcileRule): Promise<number> {
    const r = this.validateRule(input);
    const res = await this.db.execute(
      `INSERT INTO reconcile_rules (name, detail_account_id, charge_account_id, charge_store_pattern, window_days, prefer)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [r.name, r.detailAccountId, r.chargeAccountId, r.chargeStorePattern, r.windowDays, r.prefer],
    );
    return Number(res.lastInsertId);
  }

  async updateReconcileRule(id: number, input: NewReconcileRule): Promise<void> {
    const r = this.validateRule(input);
    await this.db.execute(
      `UPDATE reconcile_rules SET name = ?, detail_account_id = ?, charge_account_id = ?, charge_store_pattern = ?,
         window_days = ?, prefer = ? WHERE id = ?`,
      [r.name, r.detailAccountId, r.chargeAccountId, r.chargeStorePattern, r.windowDays, r.prefer, id],
    );
  }

  async deleteReconcileRule(id: number): Promise<void> {
    await this.db.execute("UPDATE links SET rule_id = NULL WHERE rule_id = ?", [id]);
    await this.db.execute("DELETE FROM reconcile_rules WHERE id = ?", [id]);
  }

  // ---------- 組 ----------

  async listLinks(kind?: LinkKind): Promise<Link[]> {
    const links = await this.db.select<{
      id: number;
      kind: LinkKind;
      counted_role: string;
      rule_id: number | null;
      created_at: string;
    }>(`SELECT * FROM links${kind ? " WHERE kind = ?" : ""} ORDER BY id`, kind ? [kind] : []);
    const members = await this.db.select<{ link_id: number; transaction_id: number; role: string }>(
      `SELECT m.link_id, m.transaction_id, m.role FROM link_members m JOIN links l ON l.id = m.link_id
       ${kind ? "WHERE l.kind = ?" : ""} ORDER BY m.link_id, m.transaction_id`,
      kind ? [kind] : [],
    );
    const byLink = new Map<number, Link["members"]>();
    for (const m of members) {
      const list = byLink.get(m.link_id) ?? [];
      list.push({ transactionId: m.transaction_id, role: m.role });
      byLink.set(m.link_id, list);
    }
    return links.map((l) => ({
      id: l.id,
      kind: l.kind,
      countedRole: l.counted_role,
      ruleId: l.rule_id,
      createdAt: l.created_at,
      members: byLink.get(l.id) ?? [],
    }));
  }

  async createLink(link: NewLink): Promise<number> {
    const ids = link.members.map((m) => m.transactionId);
    if (ids.length < (link.kind === "transfer" ? 1 : 2)) throw new Error("組には 2 件以上の取引が必要です");
    if (new Set(ids).size !== ids.length) throw new Error("同じ取引が 2 回選ばれています");
    const marks = ids.map(() => "?").join(",");
    const [taken] = await this.db.select<{ n: number }>(
      `SELECT COUNT(*) AS n FROM link_members WHERE transaction_id IN (${marks})`,
      ids,
    );
    if ((taken?.n ?? 0) > 0) throw new Error("既に別の組に属している取引が含まれています");
    const [exists] = await this.db.select<{ n: number }>(
      `SELECT COUNT(*) AS n FROM transactions WHERE id IN (${marks})`,
      ids,
    );
    if ((exists?.n ?? 0) !== ids.length) throw new Error("存在しない取引が含まれています");
    const res = await this.db.execute(
      "INSERT INTO links (kind, counted_role, rule_id, created_at) VALUES (?, ?, ?, ?)",
      [link.kind, link.countedRole, link.ruleId ?? null, new Date().toISOString()],
    );
    const linkId = Number(res.lastInsertId);
    try {
      await this.db.execute(
        `INSERT INTO link_members (link_id, transaction_id, role) VALUES ${placeholders(link.members.length, 3)}`,
        link.members.flatMap((m) => [linkId, m.transactionId, m.role]),
      );
    } catch (e) {
      await this.db.execute("DELETE FROM links WHERE id = ?", [linkId]);
      throw e;
    }
    return linkId;
  }

  async deleteLink(id: number): Promise<void> {
    await this.db.execute("DELETE FROM link_sources WHERE link_id = ?", [id]);
    await this.db.execute("DELETE FROM link_members WHERE link_id = ?", [id]);
    await this.db.execute("DELETE FROM links WHERE id = ?", [id]);
  }

  async setLinkCountedRole(id: number, role: string): Promise<void> {
    await this.db.execute("UPDATE links SET counted_role = ? WHERE id = ?", [role, id]);
  }

  // ---------- 取込形式 ----------

  async listImportDefinitions(): Promise<StoredDefinition[]> {
    return this.db.select<StoredDefinition>(
      "SELECT id, name, body FROM import_definitions ORDER BY name, id",
    );
  }

  async saveImportDefinition(d: StoredDefinition): Promise<void> {
    await this.db.execute(
      `INSERT INTO import_definitions (id, name, body) VALUES (?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, body = excluded.body`,
      [d.id, d.name, d.body],
    );
  }

  async deleteImportDefinition(id: string): Promise<void> {
    await this.db.execute("DELETE FROM import_definitions WHERE id = ?", [id]);
  }

  async fillCategoriesFromHistory(batchId?: number): Promise<number> {
    const target = `category_id IS NULL AND store <> '' AND kind IN ('payment', 'income')${
      batchId === undefined ? "" : " AND raw_entry_id IN (SELECT id FROM raw_entries WHERE batch_id = ?)"
    }`;
    const params = batchId === undefined ? [] : [batchId];
    const [before] = await this.db.select<{ n: number }>(
      `SELECT COUNT(*) AS n FROM transactions WHERE ${target}`,
      params,
    );
    await this.db.execute(
      `UPDATE transactions SET category_id = (
         SELECT h.category_id FROM transactions h
         WHERE h.store = transactions.store AND h.kind = transactions.kind AND h.category_id IS NOT NULL
         GROUP BY h.category_id ORDER BY COUNT(*) DESC, MAX(h.id) DESC LIMIT 1)
       WHERE ${target}`,
      params,
    );
    const [after] = await this.db.select<{ n: number }>(
      `SELECT COUNT(*) AS n FROM transactions WHERE ${target}`,
      params,
    );
    return (before?.n ?? 0) - (after?.n ?? 0);
  }

  // ---------- 分類ルール ----------

  async listCategoryRules(): Promise<CategoryRule[]> {
    const rows = await this.db.select<{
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

  async saveAiCategoryRules(rules: readonly AiCategoryRule[]): Promise<void> {
    for (const part of chunks(rules)) {
      await this.db.execute(
        `INSERT INTO category_rules (store_key, kind, store, category_id, origin)
         VALUES ${placeholders(part.length, 5)}
         ON CONFLICT (store_key, kind) DO UPDATE SET store = excluded.store, category_id = excluded.category_id
         WHERE origin = 'ai'`,
        part.flatMap((r) => [r.storeKey, r.kind, r.store, r.categoryId, "ai"]),
      );
    }
  }

  async deleteCategoryRule(key: string, kind: CategoryRule["kind"]): Promise<void> {
    await this.db.execute("DELETE FROM category_rules WHERE store_key = ? AND kind = ?", [key, kind]);
  }

  /** 同じキーになるお店の表記（キーの計算は SQL ではできないため、表記の一覧から選ぶ） */
  private async spellings(key: string, kind: string): Promise<string[]> {
    const rows = await this.db.select<{ store: string }>(
      "SELECT DISTINCT store FROM transactions WHERE kind = ? AND store <> ''",
      [kind],
    );
    return rows.map((r) => r.store).filter((s) => storeKey(s) === key);
  }

  private async uncategorizedStores(extra = "") {
    const rows = await this.db.select<{ store: string; kind: CategoryRule["kind"] }>(
      `SELECT DISTINCT t.store, t.kind FROM transactions t
       WHERE t.category_id IS NULL AND t.store <> '' AND t.kind IN ('payment', 'income')${extra}
       ORDER BY t.store, t.kind`,
    );
    return rows.map((r) => ({ ...r, storeKey: storeKey(r.store) }));
  }

  async applyCategoryRules(): Promise<number> {
    const rules = new Map(
      (await this.listCategoryRules()).map((r) => [`${r.kind}|${r.storeKey}`, r.categoryId]),
    );
    let count = 0;
    for (const s of await this.uncategorizedStores()) {
      const categoryId = rules.get(`${s.kind}|${s.storeKey}`);
      if (categoryId === undefined || categoryId === null) continue;
      const r = await this.db.execute(
        "UPDATE transactions SET category_id = ? WHERE category_id IS NULL AND store = ? AND kind = ?",
        [categoryId, s.store, s.kind],
      );
      count += r.rowsAffected;
    }
    return count;
  }

  async listUnclassifiedStores(): Promise<UnclassifiedStore[]> {
    const known = new Set((await this.listCategoryRules()).map((r) => `${r.kind}|${r.storeKey}`));
    const out = new Map<string, UnclassifiedStore>();
    const notTransfer = ` AND NOT EXISTS (SELECT 1 FROM link_members m JOIN links l ON l.id = m.link_id
      WHERE m.transaction_id = t.id AND l.kind = 'transfer')`;
    for (const s of await this.uncategorizedStores(notTransfer)) {
      const id = `${s.kind}|${s.storeKey}`;
      if (s.storeKey && !known.has(id) && !out.has(id)) out.set(id, s);
    }
    return [...out.values()];
  }

  async assignCategory(transactionId: number, categoryId: number | null): Promise<number> {
    const [tx] = await this.db.select<{ store: string; kind: string }>(
      "SELECT store, kind FROM transactions WHERE id = ?",
      [transactionId],
    );
    if (!tx) throw new Error("取引が見つかりません");
    await this.updateTransaction(transactionId, { categoryId });
    const key = storeKey(tx.store);
    if (!key || (tx.kind !== "payment" && tx.kind !== "income")) return 0;
    if (categoryId === null) {
      await this.deleteCategoryRule(key, tx.kind);
      return 0;
    }
    const [old] = await this.db.select<{ category_id: number | null; origin: string }>(
      "SELECT category_id, origin FROM category_rules WHERE store_key = ? AND kind = ?",
      [key, tx.kind],
    );
    await this.db.execute(
      `INSERT INTO category_rules (store_key, kind, store, category_id, origin) VALUES (?, ?, ?, ?, 'user')
       ON CONFLICT (store_key, kind) DO UPDATE SET category_id = excluded.category_id, origin = 'user'`,
      [key, tx.kind, tx.store, categoryId],
    );
    const replaced = old?.origin === "ai" ? old.category_id : null;
    let count = 0;
    for (const store of await this.spellings(key, tx.kind)) {
      const r = await this.db.execute(
        `UPDATE transactions SET category_id = ?
         WHERE id <> ? AND store = ? AND kind = ? AND (category_id IS NULL OR category_id = ?)
           AND category_id IS NOT ?`,
        [categoryId, transactionId, store, tx.kind, replaced, categoryId],
      );
      count += r.rowsAffected;
    }
    return count;
  }

  // ---------- 設定 ----------

  async getSetting(key: string): Promise<string | null> {
    const [row] = await this.db.select<{ value: string }>("SELECT value FROM settings WHERE key = ?", [key]);
    return row?.value ?? null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    await this.db.execute(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      [key, value],
    );
  }

  // ---------- 振替ルール ----------

  async listTransferRules(): Promise<TransferRule[]> {
    const rows = await this.db.select<{ id: number; store_pattern: string; account_id: number | null }>(
      "SELECT id, store_pattern, account_id FROM transfer_rules ORDER BY id",
    );
    return rows.map((r) => ({ id: r.id, storePattern: r.store_pattern, accountId: r.account_id }));
  }

  async createTransferRule(rule: NewTransferRule): Promise<number> {
    const pattern = rule.storePattern.trim();
    if (!pattern) throw new Error("お店に含まれる文字を入力してください");
    const res = await this.db.execute(
      "INSERT INTO transfer_rules (store_pattern, account_id) VALUES (?, ?)",
      [pattern, rule.accountId],
    );
    await this.applyTransferRules();
    return Number(res.lastInsertId);
  }

  async deleteTransferRule(id: number): Promise<void> {
    const links = await this.db.select<{ link_id: number }>(
      "SELECT link_id FROM link_sources WHERE transfer_rule_id = ?",
      [id],
    );
    for (const l of links) await this.deleteLink(l.link_id);
    await this.db.execute("DELETE FROM transfer_rules WHERE id = ?", [id]);
  }

  async applyTransferRules(): Promise<number> {
    let count = 0;
    for (const rule of await this.listTransferRules()) {
      const params: SqlValue[] = [rule.storePattern];
      let accountCond = "";
      if (rule.accountId !== null) {
        accountCond = " AND (t.from_account_id = ? OR t.to_account_id = ?)";
        params.push(rule.accountId, rule.accountId);
      }
      const rows = await this.db.select<{ id: number; kind: string }>(
        `SELECT t.id, t.kind FROM transactions t
         WHERE t.kind IN ('payment', 'income') AND instr(t.store, ?) > 0${accountCond}
           AND NOT EXISTS (SELECT 1 FROM link_members m WHERE m.transaction_id = t.id)`,
        params,
      );
      for (const row of rows) {
        const linkId = await this.createLink({
          kind: "transfer",
          countedRole: "none",
          members: [{ transactionId: row.id, role: row.kind === "payment" ? "out" : "in" }],
        });
        await this.db.execute("INSERT INTO link_sources (link_id, transfer_rule_id) VALUES (?, ?)", [
          linkId,
          rule.id,
        ]);
        count++;
      }
    }
    return count;
  }
}

function categoryKey(e: NormalizedEntry): string {
  return `${e.categoryKind}|${e.category}|${e.subcategory}`;
}
