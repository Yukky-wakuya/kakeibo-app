/** 取引を選んで組（照合・重複・振替）にする。相手の候補を探す */
import { addDays } from "./dates";
import type { LedgerRow, LinkKind, NewLink, OverlapRole } from "./model";
import { accountOf, findDuplicatePairs, findTransferPairs } from "./pairing";
import type { LedgerRepository } from "./ports";
import { findOverlapCandidates } from "./reconcile";

const DUPLICATE_DAYS = 2;
const TRANSFER_DAYS = 3;
const OVERLAP_DAYS = 7;

export interface LinkChoice {
  kind: LinkKind;
  /** 照合なら請求、重複なら集計に使う取引。振替では使わない */
  mainId?: number;
  /** 照合で集計に使う側（既定は明細） */
  prefer?: OverlapRole;
}

/** 選んだ取引から作る組。作れない選び方なら、理由を付けて失敗する */
export function planLink(rows: readonly LedgerRow[], { kind, mainId, prefer }: LinkChoice): NewLink {
  if (rows.some((r) => r.link)) throw new Error("既に結びつけた取引が含まれています。先に解除してください");
  if (rows.some((r) => r.kind !== "payment" && r.kind !== "income"))
    throw new Error("結びつけられるのは支出と収入の取引だけです");
  const payments = rows.filter((r) => r.kind === "payment");

  if (kind === "transfer") {
    const [first, second] = rows;
    if (!first || rows.length > 2)
      throw new Error("振替にするには、1 件か、出金と入金の 2 件を選んでください");
    if (second && payments.length !== 1)
      throw new Error("2 件を振替にするには、支出と収入を 1 件ずつ選んでください");
    if (second && accountOf(first) === accountOf(second))
      throw new Error("振替にするには、違う口座の取引を選んでください");
    return {
      kind,
      countedRole: "none",
      members: rows.map((r) => ({ transactionId: r.id, role: r.kind === "payment" ? "out" : "in" })),
    };
  }
  if (kind === "duplicate") {
    if (rows.length !== 2 || payments.length === 1)
      throw new Error("重複にするには、支出どうしか収入どうしの 2 件を選んでください");
    const [first, second] = [...rows].sort((a, b) => a.id - b.id) as [LedgerRow, LedgerRow];
    return {
      kind,
      countedRole: mainId === second.id ? "second" : "first",
      members: [
        { transactionId: first.id, role: "first" },
        { transactionId: second.id, role: "second" },
      ],
    };
  }
  if (rows.length < 2 || payments.length !== rows.length)
    throw new Error("照合するには、請求 1 件とその明細（どちらも支出）を選んでください");
  if (!rows.some((r) => r.id === mainId)) throw new Error("どれが請求かを選んでください");
  return {
    kind,
    countedRole: prefer ?? "detail",
    members: rows.map((r) => ({ transactionId: r.id, role: r.id === mainId ? "charge" : "detail" })),
  };
}

/** 照合で請求らしい取引。ほかの合計と金額が同じもの、なければ金額の最も大きいもの */
export function likelyCharge(rows: readonly LedgerRow[]): number | undefined {
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const exact = rows.find((r) => r.amount * 2 === total);
  return (exact ?? [...rows].sort((a, b) => b.amount - a.amount)[0])?.id;
}

export interface PartnerSuggestion {
  kind: LinkKind;
  partners: LedgerRow[];
  /** 同じ金額になる別の組み合わせがある */
  ambiguous: boolean;
}

/** 1 件の取引と結びつけられそうな相手。照合は、この取引を請求とみて明細を探す */
export async function suggestPartners(repo: LedgerRepository, row: LedgerRow): Promise<PartnerSuggestion[]> {
  if (row.link) return [];
  const near = (
    await repo.listTransactions({
      from: addDays(row.date, -OVERLAP_DAYS),
      to: addDays(row.date, OVERLAP_DAYS),
      sort: "import-order",
    })
  ).filter((r) => r.id !== row.id && r.link === null);
  const one = (kind: LinkKind, match: (r: LedgerRow) => boolean): PartnerSuggestion[] =>
    near.filter(match).map((r, _, all) => ({ kind, partners: [r], ambiguous: all.length > 1 }));

  const result = [
    ...one("duplicate", (r) => findDuplicatePairs([row, r], DUPLICATE_DAYS).length > 0),
    ...one("transfer", (r) => findTransferPairs([row, r], TRANSFER_DAYS).length > 0),
  ];
  if (row.kind !== "payment" || row.amount === 0) return result;
  const others = near.filter((r) => r.kind === "payment" && r.fromAccount !== row.fromAccount);
  for (const account of new Set(others.map((r) => r.fromAccount))) {
    const details = others.filter((r) => r.fromAccount === account);
    const [found] = findOverlapCandidates(details, [row], { windowDays: OVERLAP_DAYS });
    if (!found) continue;
    const ids = new Set(found.detailIds);
    result.push({
      kind: "overlap",
      partners: details.filter((d) => ids.has(d.id)),
      ambiguous: found.ambiguous,
    });
  }
  return result;
}
