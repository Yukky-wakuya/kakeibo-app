# Implementation Plan: 週間レポート

- **core**: `report.ts`（週の計算・送るべき週の判定・集計・本文）。ポート `ReportWriter`（AI）と `Notifier`（通知先）。
- **storage-sqlite**: `periodSummary(from, to)`（`monthlySummary` も同じ SQL を使う）と `lastImportAt()`。
- **packages/adapter-claude**: `ClaudeReportWriter`。呼び出しと失敗の扱いは分類と共通にする。
- **packages/adapter-slack**: `SlackNotifier`。Block Kit の `plain_text` にして、お店の名前が書式やメンションにならないようにする。
- **desktop**: 「週間レポート」画面、`report.ts`（自動送信の判定と記録）、Rust の `slack_post`。
  Slack の Webhook は CORS に対応しておらず、URL も秘密のため、送信は Rust で行う（reqwest + Windows の TLS）。

通知先を増やすときは `Notifier` を実装したパッケージを足し、`report.ts` で選ぶ。

Constitution Check: I（ポート経由）・III（計算はコード）・V（テスト先行）・VI（利用者が設定した送信先だけ）に適合。
VII: 依存の追加は reqwest の直接利用（Tauri が既に使っている版）だけ。
