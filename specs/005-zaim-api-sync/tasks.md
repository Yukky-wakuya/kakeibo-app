---
description: "Tasks for 005 Zaim API との同期"
---

# Tasks: Zaim API との同期

- [x] T001 adapter-zaim-api: OAuth 1.0a 署名のテスト（RFC 5849 / 公開テストベクタ）と実装
- [x] T002 adapter-zaim-api: `ZaimApiClient`（トークン取得・許可 URL・記録のページ送り・マスタ・書き込み）を模擬 HTTP でテスト・実装
- [x] T003 adapter-zaim-api: money JSON → 正規化明細の Importer（削除済み・書き戻し済みを除く）
- [x] T004 adapter-zaim-api: 書き戻しの対応付け（カテゴリ・内訳・口座）とテスト
- [x] T005 core/storage: 同期の対応表（sync_links）ポートとマイグレーション要素 5
- [x] T006 desktop(Rust): keyring コマンド、plugin-http（api.zaim.net のみ）、plugin-opener、権限
- [x] T007 desktop: 「Zaim 連携」ページ（設定・接続・取り込み・書き戻しの確認と実行）
- [x] T008 `pnpm check` / `pnpm test`・Rust ビルド・起動確認、CLAUDE.md 更新
