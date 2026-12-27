# Implementation Plan: 全体の点検と整理

- **core**: `money.ts`・`dates.ts` に重複をまとめる。`LedgerRepository` を分野ごとのポートに分け、継承で束ねる。
- **storage-sqlite**: 1 つのクラスを分野ごとの関数に分け、`createLedgerRepository` で組み立てる。`SqlDriver.transaction` を追加。
- **desktop**: `views` / `components` / `flows` / `hooks` / `styles` に分ける。操作は `useAction` に統一。
- **Rust**: `tauri-plugin-single-instance`（リリース版だけ）。rustfmt と clippy を CI に追加。

## Constitution Check

- I・II・III・V・VI・VII: 適合。
- **IV（Zaim 互換）: 不適合が残っている**。008 で利用者の依頼により書き出しを削除したが、憲章は「Zaim 形式で書き出せること」
  を MUST としている。改訂はプルリクエストで行う決まりのため、ここでは変えず、利用者の判断を待つ。

## 残すもの

`persons`・`person_rules`・`sync_links` のテーブルは使っていないが、既存のデータベースの列が参照しているため消さない。
