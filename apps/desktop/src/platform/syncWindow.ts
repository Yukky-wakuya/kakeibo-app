import type { SiteId, Snapshot } from "@oiko/adapter-rakuten-web";
import type { ShopId, ShopPage } from "@oiko/adapter-shop-web";
import type { Period } from "@oiko/core";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** 楽天・Amazon のサイトを開く専用の窓（Rust 側の sync） */
export const syncWindow = {
  open: (id: SiteId | ShopId, visible: boolean) => invoke<void>("sync_open", { id, visible }),
  /** 窓が閉じられていれば "closed" で失敗する */
  snapshot: async (id: SiteId) =>
    JSON.parse(await invoke<string>("sync_snapshot", { id })) as Snapshot | null,
  click: (id: SiteId, index: number) => invoke<void>("sync_click", { id, index }),
  goto: (id: SiteId | ShopId, url: string) => invoke<void>("sync_goto", { id, url }),
  login: (id: SiteId) => invoke<void>("sync_login", { id }),
  /** 合言葉認証に答えて送る。答えられなければ理由が返る（答えは Rust だけが読む） */
  passphrase: (id: SiteId) => invoke<string | null>("sync_passphrase", { id }),
  /** 明細の期間を、空の欄にだけ入れる */
  period: (id: SiteId, { from, to }: Period) => invoke<void>("sync_period", { id, from, to }),
  /** 購入履歴のページを読む。窓が閉じられていれば "closed" で失敗する */
  orders: async (id: ShopId) => JSON.parse(await invoke<string>("sync_orders", { id })) as ShopPage | null,
  /** 読めなかったページの骨組み（文字は伏せる）を PC 内に保存し、その場所を返す */
  outline: (id: ShopId) => invoke<string>("sync_outline", { id }),
  close: (id: SiteId | ShopId) => invoke<void>("sync_close", { id }),
};

export const onDownload = (id: SiteId, handler: (fileName: string, bytes: Uint8Array) => void) =>
  listen<{ site: SiteId; fileName: string; bytes: number[] }>("sync-download", (e) => {
    if (e.payload.site === id) handler(e.payload.fileName, new Uint8Array(e.payload.bytes));
  });
