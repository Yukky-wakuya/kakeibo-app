import type { OrderSource } from "@oiko/core";

export type ShopId = "amazon" | "rakuten-ichiba";

export interface Shop extends OrderSource {
  id: ShopId;
  name: string;
  /** 購入履歴の n ページ目（1 始まり） */
  listUrl: (page: number) => string;
  /** 注文の詳細。開いてはいけない URL なら null */
  detailUrl: (order: { id: string; url: string }) => string | null;
}

/** 楽天の注文の詳細があるページ（楽天市場・楽天ブックス・楽天ビック） */
const RAKUTEN_DETAIL =
  /^https:\/\/(order\.my\.rakuten\.co\.jp\/purchase-history\/|books\.rakuten\.co\.jp\/mypage\/delivery\/|biccamera\.rakuten\.co\.jp\/mypage\/detail\/)/;

/** 最初に開くページと、開いてよいサイトは Rust 側（sync/mod.rs）で決める */
export const SHOPS: readonly Shop[] = [
  {
    id: "amazon",
    name: "Amazon",
    sourceKind: "order:amazon",
    // AWS（AMAZON WEB SERVICES）やダウンロード販売は注文履歴に出ないため含めない
    chargeStore: /AMAZON\.CO\.JP|AMAZON ?MKTPL|アマゾン/,
    listUrl: (page) =>
      `https://www.amazon.co.jp/your-orders/orders?timeFilter=months-3&startIndex=${(page - 1) * 10}`,
    detailUrl: ({ id }) =>
      `https://www.amazon.co.jp/gp/your-account/order-details?orderID=${encodeURIComponent(id)}`,
  },
  {
    id: "rakuten-ichiba",
    name: "楽天市場",
    sourceKind: "order:rakuten-ichiba",
    chargeStore: /楽天(市場|ブックス|ビック|24)|ラクテンイチバ|RAKUTEN ?ICHIBA/,
    listUrl: (page) => `https://order.my.rakuten.co.jp/purchase-history/order-list?page=${page}`,
    detailUrl: ({ url }) => (RAKUTEN_DETAIL.test(url) ? url : null),
  },
];
