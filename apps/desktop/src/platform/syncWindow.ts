import type { SiteId, Snapshot } from "@oiko/adapter-rakuten-web";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** 楽天のサイトを開く専用の窓（Rust 側の sync） */
export const syncWindow = {
  open: (id: SiteId, visible: boolean) => invoke<void>("sync_open", { id, visible }),
  /** 窓が閉じられていれば "closed" で失敗する */
  snapshot: async (id: SiteId) =>
    JSON.parse(await invoke<string>("sync_snapshot", { id })) as Snapshot | null,
  click: (id: SiteId, index: number) => invoke<void>("sync_click", { id, index }),
  goto: (id: SiteId, url: string) => invoke<void>("sync_goto", { id, url }),
  login: (id: SiteId) => invoke<void>("sync_login", { id }),
  close: (id: SiteId) => invoke<void>("sync_close", { id }),
};

export const onDownload = (id: SiteId, handler: (fileName: string, bytes: Uint8Array) => void) =>
  listen<{ site: SiteId; fileName: string; bytes: number[] }>("sync-download", (e) => {
    if (e.payload.site === id) handler(e.payload.fileName, new Uint8Array(e.payload.bytes));
  });
