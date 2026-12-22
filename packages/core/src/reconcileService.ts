import type { LedgerRow, ReconcileRule } from "./model";
import type { LedgerRepository } from "./ports";
import { findOverlapCandidates } from "./reconcile";

export interface OverlapPool {
  /** 未照合の請求（請求側口座の支出で、お店が条件に合うもの） */
  charges: LedgerRow[];
  /** 未照合の明細（明細側口座の支出） */
  details: LedgerRow[];
}

export interface OverlapSuggestion {
  charge: LedgerRow;
  details: LedgerRow[];
  ambiguous: boolean;
}

/** ルールの対象になる、まだどの組にも属していない取引 */
export async function overlapPool(repo: LedgerRepository, rule: ReconcileRule): Promise<OverlapPool> {
  const accounts = new Map((await repo.listAccounts()).map((a) => [a.id, a.name]));
  const chargeAccount = accounts.get(rule.chargeAccountId);
  const detailAccount = accounts.get(rule.detailAccountId);
  const pattern = rule.chargeStorePattern.trim();
  const open = (r: LedgerRow) => r.kind === "payment" && r.link === null;
  const charges = (
    await repo.listTransactions({ accountId: rule.chargeAccountId, sort: "import-order" })
  ).filter(
    (r) => open(r) && r.fromAccount === chargeAccount && (pattern === "" || r.store.includes(pattern)),
  );
  const details = (
    await repo.listTransactions({ accountId: rule.detailAccountId, sort: "import-order" })
  ).filter((r) => open(r) && r.fromAccount === detailAccount);
  return { charges, details };
}

export async function suggestOverlaps(
  repo: LedgerRepository,
  rule: ReconcileRule,
): Promise<OverlapSuggestion[]> {
  const { charges, details } = await overlapPool(repo, rule);
  const byId = new Map([...charges, ...details].map((r) => [r.id, r]));
  return findOverlapCandidates(details, charges, { windowDays: rule.windowDays }).map((c) => ({
    charge: byId.get(c.chargeId) as LedgerRow,
    details: c.detailIds.map((id) => byId.get(id) as LedgerRow),
    ambiguous: c.ambiguous,
  }));
}

/** 請求と明細を「重なり」の組にする。優先は既定でルールの設定 */
export function linkOverlap(
  repo: LedgerRepository,
  input: {
    chargeIds: readonly number[];
    detailIds: readonly number[];
    prefer: "detail" | "charge";
    ruleId?: number;
  },
): Promise<number> {
  if (input.chargeIds.length === 0 || input.detailIds.length === 0) {
    return Promise.reject(new Error("請求と明細をそれぞれ 1 件以上選んでください"));
  }
  return repo.createLink({
    kind: "overlap",
    countedRole: input.prefer,
    ruleId: input.ruleId ?? null,
    members: [
      ...input.chargeIds.map((id) => ({ transactionId: id, role: "charge" })),
      ...input.detailIds.map((id) => ({ transactionId: id, role: "detail" })),
    ],
  });
}
