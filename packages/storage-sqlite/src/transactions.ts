import {
  type AmountByKey,
  categoryKindOf,
  isDate,
  type LedgerRow,
  type LinkKind,
  type MonthlySummary,
  monthPeriod,
  type PeriodSummary,
  type TransactionFilter,
  type TransactionPatch,
  type TransactionRepository,
} from "@oiko/core";
import type { SqlDriver, SqlValue } from "./driver";
import { EXCLUSION_RULE_ID, refreshExclusionStores } from "./exclusions";
import { bool, count } from "./sql";

interface TxRow {
  id: number;
  kind: LedgerRow["kind"];
  date: string;
  original_date: string | null;
  amount: number;
  from_account: string | null;
  to_account: string | null;
  category_id: number | null;
  category_name: string | null;
  parent_name: string | null;
  item: string;
  memo: string;
  store: string;
  original_item: string | null;
  original_store: string | null;
  include_in_totals: number;
  by_item: number;
  source_kind: string;
  source_label: string;
  link_id: number | null;
  link_kind: LinkKind | null;
  link_role: string | null;
  link_counted_role: string | null;
  exclusion_rule_id: number | null;
}

const TX_SELECT = `
  SELECT t.id, t.kind, t.date, t.original_date, t.amount,
         fa.name AS from_account, ta.name AS to_account,
         t.category_id, c.name AS category_name, pc.name AS parent_name,
         t.item, t.memo, t.store, t.original_item, t.original_store, t.include_in_totals, t.by_item,
         s.kind AS source_kind, s.label AS source_label,
         l.id AS link_id, l.kind AS link_kind, lm.role AS link_role, l.counted_role AS link_counted_role,
         ${EXCLUSION_RULE_ID} AS exclusion_rule_id
  FROM transactions t
  JOIN raw_entries r ON r.id = t.raw_entry_id
  JOIN sources s ON s.id = r.source_id
  LEFT JOIN accounts fa ON fa.id = t.from_account_id
  LEFT JOIN accounts ta ON ta.id = t.to_account_id
  LEFT JOIN categories c ON c.id = t.category_id
  LEFT JOIN categories pc ON pc.id = c.parent_id
  LEFT JOIN link_members lm ON lm.transaction_id = t.id
  LEFT JOIN links l ON l.id = lm.link_id`;

/** 組の中で集計に使わない側の取引と、除外ルールに当てはまる取引を除く条件 */
const NOT_SUPPRESSED = `${EXCLUSION_RULE_ID} IS NULL AND NOT EXISTS (
  SELECT 1 FROM link_members sm JOIN links sl ON sl.id = sm.link_id
  WHERE sm.transaction_id = t.id AND sm.role <> sl.counted_role)`;

function toLedgerRow(r: TxRow): LedgerRow {
  const isSub = r.parent_name !== null;
  return {
    id: r.id,
    kind: r.kind,
    date: r.date,
    originalDate: r.original_date,
    amount: r.amount,
    fromAccount: r.from_account,
    toAccount: r.to_account,
    categoryId: r.category_id,
    categoryKind: categoryKindOf(r.kind),
    category: isSub ? r.parent_name : r.category_name,
    subcategory: isSub ? r.category_name : null,
    item: r.item,
    memo: r.memo,
    store: r.store,
    originalItem: r.original_item,
    originalStore: r.original_store,
    includeInTotals: r.include_in_totals === 1,
    classifyByItem: r.by_item === 1,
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
    exclusionRuleId: r.exclusion_rule_id,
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
  if (f.categoryId === "none") {
    where.push("(t.category_id IS NULL AND t.kind IN ('payment', 'income'))");
  } else if (f.categoryId !== undefined) {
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
  if (f.linked) where.push("t.id IN (SELECT transaction_id FROM link_members)");
  if (f.batchId !== undefined) {
    where.push("t.raw_entry_id IN (SELECT id FROM raw_entries WHERE batch_id = ?)");
    params.push(f.batchId);
  }
  if (f.linkId !== undefined) {
    where.push("t.id IN (SELECT transaction_id FROM link_members WHERE link_id = ?)");
    params.push(f.linkId);
  }
  return { sql: where.length ? ` WHERE ${where.join(" AND ")}` : "", params };
}

export function transactionStore(db: SqlDriver): TransactionRepository {
  async function listTransactions(filter: TransactionFilter): Promise<LedgerRow[]> {
    const { sql, params } = buildWhere(filter);
    const order = filter.sort === "import-order" ? "t.id ASC" : "t.date DESC, t.id DESC";
    const limit =
      filter.limit !== undefined
        ? ` LIMIT ${Math.trunc(filter.limit)} OFFSET ${Math.trunc(filter.offset ?? 0)}`
        : "";
    const rows = await db.select<TxRow>(`${TX_SELECT}${sql} ORDER BY ${order}${limit}`, params);
    return rows.map(toLedgerRow);
  }

  async function countTransactions(filter: TransactionFilter): Promise<number> {
    const { sql, params } = buildWhere(filter);
    return count(
      db,
      `SELECT COUNT(*) AS n FROM transactions t
       LEFT JOIN accounts fa ON fa.id = t.from_account_id
       LEFT JOIN accounts ta ON ta.id = t.to_account_id
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN categories pc ON pc.id = c.parent_id${sql}`,
      params,
    );
  }

  async function updateTransaction(id: number, patch: TransactionPatch): Promise<void> {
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
    if (patch.date !== undefined && !isDate(patch.date))
      throw new Error(`日付「${patch.date}」を解釈できません`);
    for (const column of ["date", "store", "item"] as const) {
      const value = patch[column];
      if (value === undefined) continue;
      // 右辺は更新前の値。取り込んだときの値に戻したら、直していないことにする
      sets.push(`original_${column} = NULLIF(COALESCE(original_${column}, ${column}), ?)`, `${column} = ?`);
      params.push(value, value);
    }
    if (sets.length === 0) return;
    await db.execute(`UPDATE transactions SET ${sets.join(", ")} WHERE id = ?`, [...params, id]);
    if (patch.store !== undefined) await refreshExclusionStores(db);
  }

  async function listMonths(): Promise<string[]> {
    const rows = await db.select<{ m: string }>(
      "SELECT DISTINCT substr(date, 1, 7) AS m FROM transactions ORDER BY m DESC",
    );
    return rows.map((r) => r.m);
  }

  async function periodSummary(from: string, to: string): Promise<PeriodSummary> {
    const base = `FROM transactions t
      LEFT JOIN categories c ON c.id = t.category_id
      LEFT JOIN categories pc ON pc.id = c.parent_id
      WHERE t.include_in_totals = 1 AND ${NOT_SUPPRESSED} AND t.date BETWEEN ? AND ?`;
    const [totals] = await db.select<{ income: number | null; expense: number | null }>(
      `SELECT SUM(CASE WHEN t.kind = 'income' THEN t.amount END) AS income,
              SUM(CASE WHEN t.kind = 'payment' THEN t.amount END) AS expense ${base}`,
      [from, to],
    );
    const group = async (idExpr: string, nameExpr: string): Promise<AmountByKey[]> => {
      const rows = await db.select<{ id: number | null; name: string | null; amount: number }>(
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

  async function monthlySummary(month: string): Promise<MonthlySummary> {
    const { from, to } = monthPeriod(month);
    return { month, ...(await periodSummary(from, to)) };
  }

  return {
    listTransactions,
    countTransactions,
    updateTransaction,
    listMonths,
    periodSummary,
    monthlySummary,
  };
}
