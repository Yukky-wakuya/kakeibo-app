import {
  type Account,
  type AccountBalance,
  type AccountRepository,
  type AccountUsage,
  isDate,
} from "@oiko/core";
import type { SqlDriver } from "./driver";
import { assertNoExclusionRule } from "./exclusions";
import { count } from "./sql";

export function accountStore(db: SqlDriver): AccountRepository {
  async function listAccounts(): Promise<Account[]> {
    return db.select<Account>("SELECT id, name FROM accounts ORDER BY name");
  }

  async function createAccount(input: string): Promise<number> {
    const name = input.trim();
    if (!name) throw new Error("口座名を入力してください");
    const [dup] = await db.select<{ id: number }>("SELECT id FROM accounts WHERE name = ?", [name]);
    if (dup) throw new Error(`口座「${name}」は既にあります`);
    const r = await db.execute("INSERT INTO accounts (name) VALUES (?)", [name]);
    return Number(r.lastInsertId);
  }

  async function accountUsage(id: number): Promise<AccountUsage> {
    return {
      transactions: await count(
        db,
        "SELECT COUNT(*) AS n FROM transactions WHERE from_account_id = ? OR to_account_id = ?",
        [id, id],
      ),
      rules: await count(db, "SELECT COUNT(*) AS n FROM transfer_rules WHERE account_id = ?", [id]),
    };
  }

  async function deleteAccount(id: number, moveToId?: number): Promise<void> {
    await assertNoExclusionRule(db, "account_id", [id]);
    const usage = await accountUsage(id);
    if (usage.transactions + usage.rules > 0) {
      if (moveToId === undefined)
        throw new Error("取引やルールで使われているため、移動先の口座を選んでください");
      if (moveToId === id) throw new Error("削除する口座自身には移動できません");
      const [target] = await db.select<{ id: number }>("SELECT id FROM accounts WHERE id = ?", [moveToId]);
      if (!target) throw new Error("移動先の口座が見つかりません");
      for (const [table, column] of [
        ["transactions", "from_account_id"],
        ["transactions", "to_account_id"],
        ["transfer_rules", "account_id"],
      ] as const) {
        await db.execute(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`, [moveToId, id]);
      }
    }
    // 照合ルールは 015 で使わなくなった。口座を参照していて削除の妨げになるため、残っていれば消す
    await db.execute("DELETE FROM reconcile_rules WHERE detail_account_id = ? OR charge_account_id = ?", [
      id,
      id,
    ]);
    await db.execute("DELETE FROM account_balances WHERE account_id = ?", [id]);
    await db.execute("DELETE FROM accounts WHERE id = ?", [id]);
  }

  async function listAccountBalances(): Promise<AccountBalance[]> {
    // 入金先なら +、支払元なら −。重複の組で集計に使わない側は同じお金の動きなので数えない
    const rows = await db.select<{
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

  async function setAccountBalance(accountId: number, asOf: string, amount: number): Promise<void> {
    if (!isDate(asOf)) throw new Error(`日付「${asOf}」を解釈できません`);
    if (!Number.isSafeInteger(amount)) throw new Error("残高は整数（円）で入力してください");
    await db.execute(
      `INSERT INTO account_balances (account_id, as_of, amount) VALUES (?, ?, ?)
       ON CONFLICT (account_id) DO UPDATE SET as_of = excluded.as_of, amount = excluded.amount`,
      [accountId, asOf, amount],
    );
  }

  async function clearAccountBalance(accountId: number): Promise<void> {
    await db.execute("DELETE FROM account_balances WHERE account_id = ?", [accountId]);
  }

  return {
    listAccounts,
    createAccount,
    accountUsage,
    deleteAccount,
    listAccountBalances,
    setAccountBalance,
    clearAccountBalance,
  };
}
