import type { SiteId } from "@oiko/adapter-rakuten-web";
import { invoke } from "@tauri-apps/api/core";

/** Windows の資格情報マネージャーに置く秘密。画面から読み出せるのは claude だけ（Rust 側で制限する） */
export type SecretKey = "claude" | "slack" | SiteId;

export const setSecret = (key: SecretKey, value: string) => invoke<void>("secret_set", { key, value });
export const hasSecret = (key: SecretKey) => invoke<boolean>("secret_exists", { key });
export const deleteSecret = (key: SecretKey) => invoke<void>("secret_delete", { key });
export const claudeApiKey = () => invoke<string | null>("claude_api_key");
/** 登録済みの Slack の Webhook に JSON を送る（URL は Rust だけが読む） */
export const slackPost = (body: string) => invoke<void>("slack_post", { body });
