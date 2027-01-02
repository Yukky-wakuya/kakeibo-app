import type { SiteId } from "@oiko/adapter-rakuten-web";
import { invoke } from "@tauri-apps/api/core";

/** Windows の資格情報マネージャーに置く秘密。画面から読み出せるのは claude だけ（Rust 側で制限する） */
export type SecretKey = "claude" | "slack" | "rakuten-bank-passphrase" | SiteId;

export const setSecret = (key: SecretKey, value: string) => invoke<void>("secret_set", { key, value });
export const hasSecret = (key: SecretKey) => invoke<boolean>("secret_exists", { key });
export const deleteSecret = (key: SecretKey) => invoke<void>("secret_delete", { key });
/** 登録済みの合言葉の質問（答えは返らない）。登録がなければ null */
export const passphraseQuestions = () => invoke<string[] | null>("passphrase_questions");
/** 空の番号は今の登録を残し、質問と答えは足す・置き換える。形式の誤りは Rust が断る */
export const savePassphrase = (branch: string, account: string, answers: [string, string][]) =>
  invoke<void>("passphrase_save", { branch, account, answers });
export const claudeApiKey = () => invoke<string | null>("claude_api_key");
/** 登録済みの Slack の Webhook に JSON を送る（URL は Rust だけが読む） */
export const slackPost = (body: string) => invoke<void>("slack_post", { body });
