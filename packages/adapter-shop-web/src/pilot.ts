import type { Order, OrderItem, OrderSummary } from "./orders";
import type { Shop } from "./shops";

/** 購入履歴のページから読み取ったもの（読み取りは src-tauri/src/sync/orders-*.js） */
export type ShopPage =
  | { kind: "loading" | "login" | "other" }
  | { kind: "list"; orders: OrderSummary[]; hasNext: boolean }
  | {
      kind: "detail";
      /** ページに書かれた注文番号 */
      id: string;
      total: number | null;
      items: OrderItem[];
      store: string | null;
      cancelled: boolean;
    };

export type OrderAction =
  | { type: "wait" }
  | { type: "goto"; url: string }
  /** これらの注文のうち、まだ取り込んでいないものを resolve で教える */
  | { type: "lookup"; ids: string[] }
  | { type: "needUser"; reason: string /** ログイン待ちではなく、画面を読めない */; unreadable?: boolean }
  | { type: "done" };

const SETTLE = 3_000;
const DETAIL_TIMEOUT = 20_000;
const IDLE_TIMEOUT = 30_000;
const MAX_PAGES = 30;

/**
 * 購入履歴の一覧を from の日までさかのぼり、まだ取り込んでいない注文の詳細だけを 1 件ずつ開く。
 * ページを開く以外の操作（ボタンを押すなど）はしない。ログインは利用者に任せる
 */
export class OrderPilot {
  readonly orders: Order[] = [];
  /** 支払額を読めず、取り込めなかった注文 */
  readonly skipped: string[] = [];
  /** 一覧を期間の始めまでたどれなかった */
  truncated = false;
  private page = 1;
  private readonly found = new Map<string, OrderSummary>();
  private queue: OrderSummary[] | null = null;
  private openedAt: number | null = null;
  private lastAction = Number.NEGATIVE_INFINITY;
  private lastProgress: number | null = null;

  constructor(
    private readonly shop: Shop,
    private readonly from: string,
  ) {}

  /** lookup の答え */
  resolve(newIds: readonly string[]) {
    const ids = new Set(newIds);
    // 途中で止まっても古い順に残るよう、古い注文から取る
    this.queue = [...this.found.values()].filter((o) => ids.has(o.id)).reverse();
  }

  next(p: ShopPage, now: number): OrderAction {
    this.lastProgress ??= now;
    if (now - this.lastAction < SETTLE) return { type: "wait" };
    const goto = (url: string): OrderAction => {
      this.lastAction = now;
      this.lastProgress = now;
      return { type: "goto", url };
    };
    if (p.kind === "login") {
      this.lastProgress = now;
      return { type: "needUser", reason: `画面で${this.shop.name}にログインしてください` };
    }

    if (this.queue) {
      const order = this.queue[0];
      if (!order) return { type: "done" };
      const url = this.shop.detailUrl(order);
      if (this.openedAt === null && url) {
        this.openedAt = now;
        return goto(url);
      }
      const read = p.kind === "detail" && p.id === order.id ? p : null;
      const complete = read?.cancelled || (read && read.items.length > 0 && read.total !== null);
      if (url && !complete && now - (this.openedAt ?? now) < DETAIL_TIMEOUT) return { type: "wait" };
      if (!read?.cancelled) this.add(order, read);
      this.queue.shift();
      this.openedAt = null;
      this.lastProgress = now;
      return this.next({ kind: "loading" }, now);
    }

    if (p.kind === "list") {
      const fresh = p.orders.filter((o) => !this.found.has(o.id));
      // ページを送った直後は、前のページがまだ見えていることがある
      if (fresh.length > 0 || this.page === 1) {
        for (const o of fresh) this.found.set(o.id, o);
        const reached = p.orders.some((o) => o.date < this.from);
        if (p.hasNext && !reached) {
          if (this.page < MAX_PAGES) return goto(this.shop.listUrl(++this.page));
          this.truncated = true;
        }
        return this.lookup();
      }
      if (now - this.lastProgress >= IDLE_TIMEOUT) {
        this.truncated = true;
        return this.lookup();
      }
      return { type: "wait" };
    }
    if (now - this.lastProgress < IDLE_TIMEOUT) return { type: "wait" };
    return {
      type: "needUser",
      unreadable: true,
      reason: "購入履歴を読み取れませんでした。画面に購入履歴が出ているか確かめてください",
    };
  }

  private lookup(): OrderAction {
    const wanted = [...this.found.values()].filter((o) => o.date >= this.from && !o.cancelled);
    return { type: "lookup", ids: wanted.map((o) => o.id) };
  }

  /** 詳細を読めなければ、一覧の内容だけで 1 件にする */
  private add(order: OrderSummary, read: Extract<ShopPage, { kind: "detail" }> | null) {
    const total = read?.total ?? order.total;
    if (total === null) {
      this.skipped.push(order.id);
      return;
    }
    const items = read?.items.length
      ? read.items
      : order.titles.map((name) => ({ name, price: null, quantity: 1 }));
    this.orders.push({ id: order.id, date: order.date, total, items, store: read?.store ?? null });
  }
}
