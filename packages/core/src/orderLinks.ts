/** 通販の注文（明細）と、カード・銀行の請求を自動で結びつける。両方を数えて二重になるのを防ぐ */
import { addDays, dayNumber } from "./dates";
import { planLink } from "./linkService";
import type { LedgerRow } from "./model";
import { storeDistance } from "./pairing";
import type { LedgerRepository } from "./ports";
import { findOverlapCandidates } from "./reconcile";

/** 通販の取込元 */
export interface OrderSource {
  sourceKind: string;
  /** 請求のお店の名前（NFKC・大文字にそろえたもの）の見分け方 */
  chargeStore: RegExp;
}

/** 請求は発送のときなので、注文より後になることが多い */
const BEFORE = 1;
const AFTER = 30;

/**
 * batchId の取り込みで入った注文か請求を含む組だけを作り、作った数を返す（利用者が解除した組を作り直さない）。
 * お店と金額が合い、相手が 1 つに決まるときだけ結びつける。分けて発送された注文は、商品の組み合わせでも探す
 */
export async function linkOrders(
  repo: LedgerRepository,
  sources: readonly OrderSource[],
  batchId: number,
): Promise<number> {
  const fresh = await repo.listTransactions({ batchId });
  if (fresh.length === 0) return 0;
  const isNew = new Set(fresh.map((r) => r.id));
  const dates = fresh.map((r) => r.date).sort();
  const rows = (
    await repo.listTransactions({
      from: addDays(dates[0] as string, -AFTER),
      to: addDays(dates.at(-1) as string, AFTER),
      sort: "import-order",
    })
  ).filter((r) => r.kind === "payment" && r.link === null);
  const orderKinds = new Set(sources.map((s) => s.sourceKind));
  const used = new Set<number>();
  let made = 0;
  const link = async (charge: LedgerRow, details: LedgerRow[]) => {
    await repo.createLink(planLink([charge, ...details], { kind: "overlap", mainId: charge.id }));
    for (const r of [charge, ...details]) used.add(r.id);
    made++;
  };

  for (const source of sources) {
    // 注文番号はメモに入っている
    const groups = new Map<string, LedgerRow[]>();
    for (const r of rows)
      if (r.sourceKind === source.sourceKind) groups.set(r.memo, [...(groups.get(r.memo) ?? []), r]);
    const charges = rows.filter((r) => !orderKinds.has(r.sourceKind) && r.amount > 0);
    const near = (group: LedgerRow[], c: LedgerRow) => {
      const first = group[0] as LedgerRow;
      const days = dayNumber(c.date) - dayNumber(first.date);
      const sameStore =
        source.chargeStore.test(c.store.normalize("NFKC").toUpperCase()) ||
        (first.store !== "" && c.store !== "" && storeDistance(first.store, c.store) === 0);
      return !used.has(c.id) && days >= -BEFORE && days <= AFTER && sameStore;
    };
    const fits = (group: LedgerRow[], c: LedgerRow) =>
      near(group, c) && group.reduce((sum, r) => sum + r.amount, 0) === c.amount;
    const all = [...groups.values()];
    for (const group of all) {
      const candidates = charges.filter((c) => fits(group, c));
      const [charge] = candidates;
      if (
        !charge ||
        candidates.length > 1 ||
        all.filter((g) => !used.has(g[0]?.id ?? 0) && fits(g, charge)).length > 1
      )
        continue;
      if ([charge, ...group].some((r) => isNew.has(r.id))) await link(charge, group);
    }
    for (const group of all) {
      if (group.length < 2 || used.has((group[0] as LedgerRow).id)) continue;
      const found = findOverlapCandidates(
        group,
        charges.filter((c) => near(group, c)),
        { windowDays: AFTER },
      );
      for (const f of found) {
        if (f.ambiguous) continue;
        const charge = charges.find((c) => c.id === f.chargeId) as LedgerRow;
        const details = group.filter((r) => f.detailIds.includes(r.id));
        if ([charge, ...details].some((r) => isNew.has(r.id))) await link(charge, details);
      }
    }
  }
  return made;
}
