export const ZAIM_SOURCE_KIND = "zaim-csv";

export const ZAIM_HEADER = [
  "日付",
  "方法",
  "カテゴリ",
  "カテゴリの内訳",
  "支払元",
  "入金先",
  "品目",
  "メモ",
  "お店",
  "通貨",
  "収入",
  "支出",
  "振替",
  "残高調整",
  "通貨変換前の金額",
  "集計の設定",
] as const;

export const COL = {
  date: 0,
  kind: 1,
  category: 2,
  subcategory: 3,
  from: 4,
  to: 5,
  item: 6,
  memo: 7,
  store: 8,
  currency: 9,
  income: 10,
  expense: 11,
  transfer: 12,
  balance: 13,
  originalAmount: 14,
  totals: 15,
} as const;

export const INCLUDE = "常に集計に含める";
export const EXCLUDE = "集計に含めない";
export const NONE = "-";

/** Zaim の書き出しは、半角スペースを含む値も引用符で囲む */
export const zaimExtraQuote = (field: string) => field.includes(" ");
