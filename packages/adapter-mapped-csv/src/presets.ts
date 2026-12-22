import type { MappingDefinition } from "./definition";

/**
 * 同梱の取込形式。列名は一般に知られている形に合わせている。
 * 実際の CSV と違う場合は、画面から同じ ID で上書き保存すれば直せる。
 */
export const PRESET_DEFINITIONS: readonly MappingDefinition[] = [
  {
    id: "rakuten-card",
    name: "楽天カード（利用明細 CSV）",
    account: "楽天カード",
    columns: { date: "利用日", store: "利用店名・商品名", holder: "利用者", amount: "利用金額" },
    amountPositive: "expense",
    negative: "refund",
    holderSelf: ["本人"],
  },
  {
    id: "rakuten-bank",
    name: "楽天銀行（入出金明細 CSV）",
    account: "楽天銀行",
    columns: { date: "取引日", amount: "/^入出金\\s*[(（]円[)）]$/", store: "入出金内容" },
    amountPositive: "income",
    negative: "opposite",
  },
];
