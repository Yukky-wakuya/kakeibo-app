import { createContext, useContext } from "react";

/** 取引一覧を開くときの絞り込み */
export interface LedgerTarget {
  /** YYYY-MM */
  month: string;
  /** "none" は未分類 */
  categoryId: number | "none";
}

/** 画面の切り替え（ページの id を渡す）。取引一覧は絞り込みを指定して開ける */
export const NavigateContext = createContext<(page: string, target?: LedgerTarget) => void>(() => {});
export const useNavigate = () => useContext(NavigateContext);

/** ほかの画面から指定された絞り込み。左の一覧から開いたときは null */
export const LedgerTargetContext = createContext<LedgerTarget | null>(null);
export const useLedgerTarget = () => useContext(LedgerTargetContext);

/** 保存した並び（JSON の配列）を復元する。なくなった画面は捨て、増えた画面は最後に足す */
export function restoreOrder<T extends string>(saved: string | null, ids: readonly T[]): T[] {
  let list: unknown = null;
  try {
    list = JSON.parse(saved ?? "null");
  } catch {
    // 壊れた保存値は初期の並びとして扱う
  }
  const known = Array.isArray(list) ? list.filter((x): x is T => ids.includes(x)) : [];
  return [...new Set([...known, ...ids])];
}

/** id を index 番目へ動かした並びを返す */
export function moveItem<T>(order: readonly T[], id: T, index: number): T[] {
  const rest = order.filter((x) => x !== id);
  rest.splice(Math.max(0, Math.min(index, rest.length)), 0, id);
  return rest;
}
