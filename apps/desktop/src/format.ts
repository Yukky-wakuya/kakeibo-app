import { type LinkKind, type TransactionKind, yen } from "@oiko/core";

export { yen };

export const KIND_LABEL: Record<TransactionKind, string> = {
  payment: "支出",
  income: "収入",
  transfer: "振替",
  balance: "残高調整",
};

export const LINK_LABEL: Record<LinkKind, string> = { overlap: "照合", duplicate: "重複", transfer: "振替" };

/** YYYY-MM → 2026年7月 */
export const monthLabel = (month: string) => `${month.slice(0, 4)}年${Number(month.slice(5))}月`;

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 利用者の時刻での日付（YYYY-MM-DD） */
export const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** 選択中の id に 1 つ足す・外す */
export function withChecked(ids: ReadonlySet<number>, id: number, checked: boolean): Set<number> {
  const next = new Set(ids);
  if (checked) next.add(id);
  else next.delete(id);
  return next;
}
