# Implementation Plan: AI によるカテゴリの自動分類

- **core**: `storeKey`（正規化）、`CategoryClassifier` ポート、`classifyUnknown` サービス。ネットワークには触れない。
- **packages/adapter-claude**: `CategoryClassifier` の Claude API 実装。公式 SDK（`@anthropic-ai/sdk`）と構造化出力を使う。
- **storage-sqlite**: マイグレーション 7 で `category_rules`（`category_id` が NULL = AI が判断できなかった）と
  `settings`（キーと値。秘密は入れない）を追加。
- **desktop**: 資格情報ストアの Rust コマンド、「AI 分類」画面、CSP の `connect-src` に `https://api.anthropic.com`。

モデルの既定は Claude Opus 5.6。お店ごとに 1 回しか聞かないため総量は小さい。画面で Sonnet / Haiku に変えられる。

## Constitution Check

I（ポート経由、core は純粋）・II（`raw_entries` は不変、変えるのは `transactions` だけ）・V（テスト先行）・
VI（利用者が設定した送信先だけ、資格情報は OS のストア）に適合。VII: 依存の追加は公式 SDK と keyring のみ。
