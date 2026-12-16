const yenFormat = new Intl.NumberFormat("ja-JP");

export const yen = (n: number) => `${n < 0 ? "-" : ""}¥${yenFormat.format(Math.abs(n))}`;

export const KIND_LABEL = { payment: "支出", income: "収入", transfer: "振替", balance: "残高調整" } as const;

export const LINK_LABEL = { overlap: "照合", duplicate: "重複", transfer: "振替" } as const;

export const FIELD_LABEL = {
  account: "口座",
  store: "お店",
  category: "大カテゴリ",
  subcategory: "内訳",
  tag: "メモのタグ",
  item: "品目",
} as const;

export const MATCH_LABEL = { exact: "と一致", contains: "を含む" } as const;

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(y, m, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}
