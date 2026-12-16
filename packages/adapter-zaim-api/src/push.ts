import type { LedgerRow } from "@oiko/core";
import type { ZaimMasters } from "./types";

export interface PushPlan {
  row: LedgerRow;
  mode: "payment" | "income";
  /** 送信するパラメータ（問題があれば null） */
  params: Record<string, string> | null;
  /** 書き戻せない理由 */
  problem: string | null;
  /** 対応付けの説明（画面表示用） */
  mapped: { category: string | null; genre: string | null; account: string | null };
}

/** Oiko の取引を Zaim の記録の作成要求に対応付ける（名前で一致させる） */
export function planPush(rows: readonly LedgerRow[], masters: ZaimMasters): PushPlan[] {
  const active = <T extends { active: number }>(xs: T[]) => xs.filter((x) => x.active === 1);
  const categories = active(masters.categories);
  const genres = active(masters.genres);
  const accounts = active(masters.accounts);
  const plans: PushPlan[] = [];
  for (const row of rows) {
    if (row.kind !== "payment" && row.kind !== "income") continue;
    const mode = row.kind;
    const accountName = mode === "payment" ? row.fromAccount : row.toAccount;
    const account = accounts.find((a) => a.name === accountName) ?? null;
    const category = categories.find((c) => c.mode === mode && c.name === row.category) ?? null;
    const genre =
      mode === "payment" && category
        ? (genres.find((g) => g.category_id === category.id && g.name === row.subcategory) ?? null)
        : null;
    let problem: string | null = null;
    if (!row.category) problem = "カテゴリがありません";
    else if (!category) problem = `Zaim にカテゴリ「${row.category}」がありません`;
    else if (mode === "payment" && !row.subcategory)
      problem = "内訳がありません（Zaim の支出には内訳が必要です）";
    else if (mode === "payment" && !genre)
      problem = `Zaim の「${row.category}」に内訳「${row.subcategory}」がありません`;
    else if (row.amount < 0) problem = "マイナスの金額は Zaim に記録できません";
    const params: Record<string, string> | null =
      problem || !category
        ? null
        : {
            category_id: String(category.id),
            ...(genre ? { genre_id: String(genre.id) } : {}),
            amount: String(row.amount),
            date: row.date,
            ...(account
              ? { [mode === "payment" ? "from_account_id" : "to_account_id"]: String(account.id) }
              : {}),
            ...(mode === "payment" && row.item ? { name: row.item } : {}),
            ...(row.store ? { place: row.store } : {}),
            ...(row.memo ? { comment: row.memo } : {}),
          };
    plans.push({
      row,
      mode,
      params,
      problem,
      mapped: {
        category: category?.name ?? null,
        genre: genre?.name ?? null,
        account: account?.name ?? null,
      },
    });
  }
  return plans;
}
