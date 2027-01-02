import { describe, expect, it } from "vitest";
import { type Order, OrderPilot, orderEntries, SHOPS, type Shop, type ShopPage } from "../src";

const amazon = SHOPS.find((s) => s.id === "amazon") as Shop;
const rakuten = SHOPS.find((s) => s.id === "rakuten-ichiba") as Shop;
const order = (o: Partial<Order>): Order => ({
  id: "1",
  date: "2026-12-10",
  total: 0,
  items: [],
  store: null,
  ...o,
});
const item = (name: string, price: number | null, quantity = 1) => ({ name, price, quantity });

describe("orderEntries（019）", () => {
  it("商品ごとに分け、差は送料・割引などにまとめて、合計を支払額に合わせる", () => {
    const entries = orderEntries(
      amazon,
      order({ total: 2900, items: [item("本", 1000, 2), item("電池", 1200)] }),
    );
    expect(entries.map((e) => [e.item, e.amount, e.occurrence])).toEqual([
      ["本（2 点）", 2000, 1],
      ["電池", 1200, 2],
      ["送料・割引など", -300, 3],
    ]);
    expect(new Set(entries.map((e) => e.contentKey)).size).toBe(1);
    expect(entries[0]).toMatchObject({ fromAccount: "Amazon", store: "Amazon", memo: "注文番号 1" });
  });

  it("商品が 1 つなら支払額の 1 件。値段を読めない商品があれば注文を 1 件にまとめる", () => {
    expect(
      orderEntries(rakuten, order({ total: 1500, items: [item("米", 1000)], store: "米店" })),
    ).toMatchObject([{ item: "米", amount: 1500, store: "米店", fromAccount: "楽天市場" }]);
    expect(
      orderEntries(amazon, order({ total: 900, items: [item("A", 500), item("B", null)] })),
    ).toMatchObject([{ item: "A ほか 1 点", amount: 900 }]);
    expect(orderEntries(amazon, order({ total: 900 }))).toMatchObject([
      { item: "（商品名なし）", amount: 900 },
    ]);
  });
});

const summary = (id: string, date: string, more = {}) => ({
  id,
  date,
  url: `https://order.my.rakuten.co.jp/purchase-history/?order_number=${id}`,
  total: 1000,
  titles: [`商品${id}`],
  cancelled: false,
  ...more,
});
const detail = (id: string, more = {}): ShopPage => ({
  kind: "detail",
  id,
  total: 1000,
  items: [item(`商品${id}`, 1000)],
  store: null,
  cancelled: false,
  ...more,
});

describe("OrderPilot（019）", () => {
  it("ログインを待ち、期間の始めまで一覧をたどって、新しい注文の詳細だけを古い順に開く", () => {
    const p = new OrderPilot(amazon, "2026-12-01");
    expect(p.next({ kind: "login" }, 0)).toMatchObject({ type: "needUser" });
    expect(p.next({ kind: "login" }, 300_000)).not.toHaveProperty("unreadable");
    const first: ShopPage = {
      kind: "list",
      hasNext: true,
      orders: [summary("5", "2026-12-20"), summary("4", "2026-12-15", { cancelled: true })],
    };
    expect(p.next(first, 301_000)).toEqual({ type: "goto", url: amazon.listUrl(2) });
    // 前のページがまだ見えている
    expect(p.next(first, 305_000)).toEqual({ type: "wait" });
    const second: ShopPage = {
      kind: "list",
      hasNext: true,
      orders: [summary("3", "2026-12-05"), summary("2", "2026-12-02"), summary("1", "2026-11-30")],
    };
    expect(p.next(second, 306_000)).toEqual({ type: "lookup", ids: ["5", "3", "2"] });
    p.resolve(["5", "3"]);
    expect(p.next(second, 307_000)).toEqual({ type: "goto", url: amazon.detailUrl(summary("3", "")) });
    expect(p.next(second, 311_000)).toEqual({ type: "wait" });
    expect(p.next(detail("3"), 312_000)).toEqual({ type: "goto", url: amazon.detailUrl(summary("5", "")) });
    expect(p.next(detail("3"), 316_000)).toEqual({ type: "wait" });
    expect(p.next(detail("5"), 317_000)).toEqual({ type: "done" });
    expect(p.orders.map((o) => [o.id, o.date, o.total])).toEqual([
      ["3", "2026-12-05", 1000],
      ["5", "2026-12-20", 1000],
    ]);
  });

  it("詳細を読めなければ一覧の内容を使い、支払額も分からなければ飛ばす。キャンセルは取り込まない", () => {
    const p = new OrderPilot(rakuten, "2026-12-01");
    const orders = [
      summary("a", "2026-12-04", { url: "https://evil.example.com/" }),
      summary("b", "2026-12-03", { total: null }),
      summary("c", "2026-12-02"),
    ];
    expect(p.next({ kind: "list", hasNext: false, orders }, 0).type).toBe("lookup");
    p.resolve(["a", "b", "c"]);
    expect(p.next({ kind: "other" }, 0).type).toBe("goto");
    expect(p.next(detail("c", { cancelled: true }), 5_000)).toMatchObject({
      type: "goto",
      url: orders[1]?.url,
    });
    // b は読めずに時間切れ。a は開いてよい URL ではないため、一覧の内容だけを使う
    expect(p.next({ kind: "other" }, 15_000)).toEqual({ type: "wait" });
    expect(p.next({ kind: "other" }, 26_000)).toEqual({ type: "done" });
    expect(p.skipped).toEqual(["b"]);
    expect(p.orders).toMatchObject([{ id: "a", total: 1000, items: [{ name: "商品a", price: null }] }]);
  });

  it("次のページが変わらなければ、読めた分だけにして途中までだと知らせる", () => {
    const p = new OrderPilot(amazon, "2026-12-01");
    const first: ShopPage = { kind: "list", hasNext: true, orders: [summary("1", "2026-12-20")] };
    expect(p.next(first, 0).type).toBe("goto");
    expect(p.next(first, 31_000)).toEqual({ type: "lookup", ids: ["1"] });
    expect(p.truncated).toBe(true);
  });

  it("注文がなければそのまま終わり、読めない画面が続けば利用者に頼む", () => {
    const p = new OrderPilot(amazon, "2026-12-01");
    expect(p.next({ kind: "list", hasNext: false, orders: [] }, 0)).toEqual({ type: "lookup", ids: [] });
    p.resolve([]);
    expect(p.next({ kind: "list", hasNext: false, orders: [] }, 1)).toEqual({ type: "done" });
    const q = new OrderPilot(amazon, "2026-12-01");
    expect(q.next({ kind: "other" }, 0)).toEqual({ type: "wait" });
    expect(q.next({ kind: "other" }, 31_000)).toMatchObject({ type: "needUser", unreadable: true });
  });
});
