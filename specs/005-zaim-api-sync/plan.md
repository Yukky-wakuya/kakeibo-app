# Implementation Plan: Zaim API との同期

**Branch**: `005-zaim-api-sync` | **Spec**: [spec.md](spec.md)

## Summary

新パッケージ `packages/adapter-zaim-api`:
- `oauth1.ts`: OAuth 1.0a の署名（Web Crypto の HMAC-SHA1。純粋・テストベクタで検証）
- `client.ts`: `ZaimApiClient`。HTTP は注入（`HttpPort`）。アプリでは tauri-plugin-http、テストでは模擬。
- `importer.ts`: `/v2/home/money` の JSON を正規化明細に変換する `Importer`（sourceKind `zaim-api`、
  同一性は Zaim の記録 ID）。取り込みは「API で取得 → JSON のバイト列 → `importFile`」で 001 の処理を再利用。
- `push.ts`: Oiko の取引 → 書き戻しの要求（カテゴリ・内訳・口座を名前で対応付け）

アプリ:
- Rust: `keyring` クレートで資格情報マネージャーを読み書きするコマンド（`secret_get/set/delete`）、
  tauri-plugin-http（宛先は `https://api.zaim.net/*` のみ）、tauri-plugin-opener（許可画面を開く）。
- 画面「Zaim 連携」。

## Storage

```sql
CREATE TABLE sync_links (
  provider TEXT NOT NULL, transaction_id INTEGER, remote_id TEXT NOT NULL, synced_at TEXT NOT NULL,
  PRIMARY KEY (provider, remote_id)
);
```
ポート: `listSyncLinks(provider)` / `addSyncLink(provider, transactionId, remoteId)`。
