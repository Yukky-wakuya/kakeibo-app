import {
  type Link,
  type LinkKind,
  type LinkRepository,
  type NewLink,
  type NewReconcileRule,
  type NewTransferRule,
  type ReconcileRule,
  storeKey,
  type TransferRule,
} from "@oiko/core";
import type { SqlDriver, SqlValue } from "./driver";
import { count, placeholders } from "./sql";

/** 銀行の明細の表記の違い（半角カナ、カナの長音を「-」で書くもの）を吸収して比べるためのキー */
const looseKey = (store: string) => storeKey(store).replace(/(?<=[ァ-ヴー])[-−‐]/g, "ー");

export function linkStore(db: SqlDriver): LinkRepository {
  function validateRule(rule: NewReconcileRule): NewReconcileRule {
    const name = rule.name.trim();
    if (!name) throw new Error("ルールの名前を入力してください");
    if (rule.detailAccountId === rule.chargeAccountId)
      throw new Error("明細側と請求側には別の口座を選んでください");
    if (!Number.isInteger(rule.windowDays) || rule.windowDays < 0 || rule.windowDays > 60) {
      throw new Error("許容日数は 0〜60 の整数で入力してください");
    }
    return { ...rule, name, chargeStorePattern: rule.chargeStorePattern.trim() };
  }

  async function listReconcileRules(): Promise<ReconcileRule[]> {
    const rows = await db.select<{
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

  async function createReconcileRule(input: NewReconcileRule): Promise<number> {
    const r = validateRule(input);
    const res = await db.execute(
      `INSERT INTO reconcile_rules (name, detail_account_id, charge_account_id, charge_store_pattern, window_days, prefer)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [r.name, r.detailAccountId, r.chargeAccountId, r.chargeStorePattern, r.windowDays, r.prefer],
    );
    return Number(res.lastInsertId);
  }

  async function updateReconcileRule(id: number, input: NewReconcileRule): Promise<void> {
    const r = validateRule(input);
    await db.execute(
      `UPDATE reconcile_rules SET name = ?, detail_account_id = ?, charge_account_id = ?, charge_store_pattern = ?,
         window_days = ?, prefer = ? WHERE id = ?`,
      [r.name, r.detailAccountId, r.chargeAccountId, r.chargeStorePattern, r.windowDays, r.prefer, id],
    );
  }

  async function deleteReconcileRule(id: number): Promise<void> {
    await db.execute("UPDATE links SET rule_id = NULL WHERE rule_id = ?", [id]);
    await db.execute("DELETE FROM reconcile_rules WHERE id = ?", [id]);
  }

  async function listLinks(kind?: LinkKind): Promise<Link[]> {
    const links = await db.select<{
      id: number;
      kind: LinkKind;
      counted_role: string;
      rule_id: number | null;
      created_at: string;
    }>(`SELECT * FROM links${kind ? " WHERE kind = ?" : ""} ORDER BY id`, kind ? [kind] : []);
    const members = await db.select<{ link_id: number; transaction_id: number; role: string }>(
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

  async function createLink(link: NewLink): Promise<number> {
    const ids = link.members.map((m) => m.transactionId);
    if (ids.length < (link.kind === "transfer" ? 1 : 2)) throw new Error("組には 2 件以上の取引が必要です");
    if (new Set(ids).size !== ids.length) throw new Error("同じ取引が 2 回選ばれています");
    const marks = ids.map(() => "?").join(",");
    const taken = await count(
      db,
      `SELECT COUNT(*) AS n FROM link_members WHERE transaction_id IN (${marks})`,
      ids,
    );
    if (taken > 0) throw new Error("既に別の組に属している取引が含まれています");
    const exists = await count(db, `SELECT COUNT(*) AS n FROM transactions WHERE id IN (${marks})`, ids);
    if (exists !== ids.length) throw new Error("存在しない取引が含まれています");
    const res = await db.execute(
      "INSERT INTO links (kind, counted_role, rule_id, created_at) VALUES (?, ?, ?, ?)",
      [link.kind, link.countedRole, link.ruleId ?? null, new Date().toISOString()],
    );
    const linkId = Number(res.lastInsertId);
    try {
      await db.execute(
        `INSERT INTO link_members (link_id, transaction_id, role) VALUES ${placeholders(link.members.length, 3)}`,
        link.members.flatMap((m) => [linkId, m.transactionId, m.role]),
      );
    } catch (e) {
      await db.execute("DELETE FROM links WHERE id = ?", [linkId]);
      throw e;
    }
    return linkId;
  }

  async function deleteLink(id: number): Promise<void> {
    await db.execute("DELETE FROM link_sources WHERE link_id = ?", [id]);
    await db.execute("DELETE FROM link_members WHERE link_id = ?", [id]);
    await db.execute("DELETE FROM links WHERE id = ?", [id]);
  }

  async function setLinkCountedRole(id: number, role: string): Promise<void> {
    await db.execute("UPDATE links SET counted_role = ? WHERE id = ?", [role, id]);
  }

  async function listTransferRules(): Promise<TransferRule[]> {
    const rows = await db.select<{
      id: number;
      store_pattern: string;
      account_id: number | null;
      applied: number;
    }>(
      `SELECT id, store_pattern, account_id,
              (SELECT COUNT(*) FROM link_sources s WHERE s.transfer_rule_id = r.id) AS applied
       FROM transfer_rules r ORDER BY id`,
    );
    return rows.map((r) => ({
      id: r.id,
      storePattern: r.store_pattern,
      accountId: r.account_id,
      applied: r.applied,
    }));
  }

  async function createTransferRule(rule: NewTransferRule): Promise<number> {
    const pattern = rule.storePattern.trim();
    if (!pattern) throw new Error("お店に含まれる文字を入力してください");
    const res = await db.execute("INSERT INTO transfer_rules (store_pattern, account_id) VALUES (?, ?)", [
      pattern,
      rule.accountId,
    ]);
    await applyTransferRules();
    return Number(res.lastInsertId);
  }

  async function deleteTransferRule(id: number): Promise<void> {
    const links = await db.select<{ link_id: number }>(
      "SELECT link_id FROM link_sources WHERE transfer_rule_id = ?",
      [id],
    );
    for (const l of links) await deleteLink(l.link_id);
    await db.execute("DELETE FROM transfer_rules WHERE id = ?", [id]);
  }

  async function applyTransferRules(): Promise<number> {
    let applied = 0;
    for (const rule of await listTransferRules()) {
      const pattern = looseKey(rule.storePattern);
      const params: SqlValue[] = [];
      let accountCond = "";
      if (rule.accountId !== null) {
        accountCond = " AND (t.from_account_id = ? OR t.to_account_id = ?)";
        params.push(rule.accountId, rule.accountId);
      }
      const rows = await db.select<{ id: number; kind: string; store: string }>(
        `SELECT t.id, t.kind, t.store FROM transactions t
         WHERE t.kind IN ('payment', 'income')${accountCond}
           AND NOT EXISTS (SELECT 1 FROM link_members m WHERE m.transaction_id = t.id)`,
        params,
      );
      for (const row of rows) {
        if (!looseKey(row.store).includes(pattern)) continue;
        const linkId = await createLink({
          kind: "transfer",
          countedRole: "none",
          members: [{ transactionId: row.id, role: row.kind === "payment" ? "out" : "in" }],
        });
        await db.execute("INSERT INTO link_sources (link_id, transfer_rule_id) VALUES (?, ?)", [
          linkId,
          rule.id,
        ]);
        applied++;
      }
    }
    return applied;
  }

  return {
    listReconcileRules,
    createReconcileRule,
    updateReconcileRule,
    deleteReconcileRule,
    listLinks,
    createLink,
    deleteLink,
    setLinkCountedRole,
    listTransferRules,
    createTransferRule,
    deleteTransferRule,
    applyTransferRules,
  };
}
