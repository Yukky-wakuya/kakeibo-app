import type { HttpPort, TokenPair } from "@oiko/adapter-zaim-api";
import { invoke } from "@tauri-apps/api/core";
import { fetch } from "@tauri-apps/plugin-http";
import { openUrl } from "@tauri-apps/plugin-opener";

/** Rust 側（tauri-plugin-http）から送る。CORS の影響を受けず、宛先は権限で api.zaim.net に限られる */
export const tauriHttp: HttpPort = async (req) => {
  const res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body });
  return { status: res.status, body: await res.text() };
};

export interface ZaimSettings {
  consumerKey: string;
  consumerSecret: string;
  /** Zaim のアプリ登録で決めたコールバック URL（既定は oob） */
  callback: string;
  access?: TokenPair;
  /** 許可待ちのリクエストトークン */
  pending?: TokenPair;
}

const KEY = "zaim";

/** 資格情報は Windows の資格情報マネージャーにだけ保存する（DB やファイルには書かない） */
export async function loadZaimSettings(): Promise<ZaimSettings | null> {
  const raw = await invoke<string | null>("secret_get", { key: KEY });
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ZaimSettings;
  } catch {
    return null;
  }
}

export const saveZaimSettings = (s: ZaimSettings) =>
  invoke<void>("secret_set", { key: KEY, value: JSON.stringify(s) });

export const deleteZaimSettings = () => invoke<void>("secret_delete", { key: KEY });

export const openInBrowser = (url: string) => openUrl(url);
