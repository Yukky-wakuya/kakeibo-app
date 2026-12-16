import type { LedgerRow } from "./model";
import { findDuplicatePairs, findTransferPairs } from "./pairing";
import type { LedgerRepository } from "./ports";

export interface PairSuggestion {
  first: LedgerRow;
  second: LedgerRow;
  ambiguous: boolean;
}

async function openRows(repo: LedgerRepository): Promise<LedgerRow[]> {
  return (await repo.listTransactions({ sort: "import-order" })).filter((r) => r.link === null);
}

function resolve(rows: LedgerRow[], pairs: { firstId: number; secondId: number; ambiguous: boolean }[]) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return pairs.map((p) => ({
    first: byId.get(p.firstId) as LedgerRow,
    second: byId.get(p.secondId) as LedgerRow,
    ambiguous: p.ambiguous,
  }));
}

export async function suggestDuplicates(repo: LedgerRepository, windowDays = 2): Promise<PairSuggestion[]> {
  const rows = await openRows(repo);
  return resolve(rows, findDuplicatePairs(rows, windowDays));
}

export async function suggestTransfers(repo: LedgerRepository, windowDays = 3): Promise<PairSuggestion[]> {
  const rows = await openRows(repo);
  return resolve(rows, findTransferPairs(rows, windowDays));
}

/** 重複の組。keep で集計に使う側を選ぶ（既定は先に取り込んだ first） */
export function linkDuplicate(
  repo: LedgerRepository,
  input: { firstId: number; secondId: number; keep?: "first" | "second" },
): Promise<number> {
  return repo.createLink({
    kind: "duplicate",
    countedRole: input.keep ?? "first",
    members: [
      { transactionId: input.firstId, role: "first" },
      { transactionId: input.secondId, role: "second" },
    ],
  });
}

/** 振替の組。すべての構成取引が収入・支出の集計から外れる */
export function linkTransfer(
  repo: LedgerRepository,
  input: { outId: number; inId: number },
): Promise<number> {
  return repo.createLink({
    kind: "transfer",
    countedRole: "none",
    members: [
      { transactionId: input.outId, role: "out" },
      { transactionId: input.inId, role: "in" },
    ],
  });
}
