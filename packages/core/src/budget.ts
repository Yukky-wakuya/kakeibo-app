import type { AmountByKey, Category } from "./model";

export interface BudgetStatus {
  categoryId: number;
  name: string;
  budget: number;
  spent: number;
  /** 予算の残り。超えていればマイナス */
  rest: number;
}

/** 予算のある大カテゴリごとの使用状況。spending は大カテゴリ別の支出（月次集計の expenseByCategory） */
export function budgetStatus(
  categories: readonly Category[],
  spending: readonly AmountByKey[],
): BudgetStatus[] {
  const spentById = new Map(spending.map((s) => [s.id, s.amount]));
  return categories.flatMap((c) => {
    if (c.budget === null) return [];
    const spent = spentById.get(c.id) ?? 0;
    return [{ categoryId: c.id, name: c.name, budget: c.budget, spent, rest: c.budget - spent }];
  });
}
