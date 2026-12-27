# Implementation Plan: 楽天の CSV の自動取得

- **packages/adapter-rakuten-web**: `Pilot`（ページの状態 → 次の操作）。純粋な状態遷移で、テストで固定する。
- **src-tauri/src/sync**: 専用の窓（独立した WebView2 のプロファイル）、状態の読み取り・クリック・ログインのスクリプト、
  ダウンロードの受け取り。受け取ったファイルは読んだ後に消す。
- **desktop**: `sync.ts`（実行・1 日 1 回の判定・取り込み）、「自動取得」画面。
- 設定と結果は `settings`（009）に保存する。新しいテーブルは作らない。

## Constitution Check

I: 取り込みは既存の `Importer` を使い core は変更しない。VI: 資格情報は OS のストアのみ。
Rust 側が増えるのは、パスワードを画面側に渡さないため（「Rust は最小限」の例外の理由）。
VII: 依存の追加は tauri-plugin-autostart のみ。ブラウザーの同梱（Playwright など）はしない。
