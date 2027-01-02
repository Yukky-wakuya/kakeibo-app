import type { NormalizedEntry } from "@oiko/core";
import type { Shop } from "./shops";

/** 購入履歴の一覧から読める内容 */
export interface OrderSummary {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  url: string;
  /** 支払額（円）。読めなければ null */
  total: number | null;
  titles: string[];
  cancelled: boolean;
}

export interface OrderItem {
  name: string;
  /** 単価（円）。読めなければ null */
  price: number | null;
  quantity: number;
}

export interface Order {
  id: string;
  date: string;
  /** 実際に支払う額（送料・クーポン・ポイントを反映した後） */
  total: number;
  items: OrderItem[];
  /** お店の名前（楽天市場のショップなど） */
  store: string | null;
}

const ADJUSTMENT = "送料・割引など";

/**
 * 注文を明細にする。商品ごとに分け、支払額との差は「送料・割引など」の 1 件にまとめるので、合計は必ず支払額になる。
 * 商品が 1 つか、値段を読めない商品があれば、注文を 1 件の明細にする。同一性は注文番号と順番で決める
 */
export function orderEntries(shop: Pick<Shop, "name" | "sourceKind">, order: Order): NormalizedEntry[] {
  const { items } = order;
  const split = items.length > 1 && items.every((i) => i.price !== null);
  const lines = split
    ? items.map((i) => ({
        name: i.quantity > 1 ? `${i.name}（${i.quantity} 点）` : i.name,
        amount: (i.price as number) * i.quantity,
      }))
    : [
        {
          name: items.length > 1 ? `${items[0]?.name} ほか ${items.length - 1} 点` : items[0]?.name,
          amount: order.total,
        },
      ];
  const rest = order.total - lines.reduce((sum, l) => sum + l.amount, 0);
  if (rest !== 0) lines.push({ name: ADJUSTMENT, amount: rest });
  const store = order.store ?? shop.name;
  return lines.map(({ name = "（商品名なし）", amount }, i) => ({
    contentKey: `${shop.sourceKind}:${order.id}`,
    occurrence: i + 1,
    payload: [order.id, order.date, store, name, String(amount), String(order.total)],
    line: i + 1,
    kind: "payment",
    date: order.date,
    amount,
    fromAccount: shop.name,
    toAccount: null,
    categoryKind: "expense",
    category: null,
    subcategory: null,
    item: name,
    memo: `注文番号 ${order.id}`,
    store,
    currency: "JPY",
    originalAmount: amount,
    includeInTotals: true,
    classifyByItem: true,
  }));
}
