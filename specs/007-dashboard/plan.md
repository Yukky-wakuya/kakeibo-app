# Implementation Plan: ダッシュボードと手入力、カテゴリの色・アイコン、負担者機能の廃止

**Branch**: `007-dashboard` | **Spec**: [spec.md](spec.md)

## 方針

- **負担者の廃止**: `Person` / `PersonRule` / `resolvePerson` と関連するポート・リポジトリ・画面・テストを削除する。
  `persons` / `person_rules` テーブルと `transactions.person_id` / `person_manual` 列は残す（マイグレーションは追加のみ）。
- **カテゴリの色・アイコン**: マイグレーション 6 で `categories` に `color` / `icon` 列を追加。`Category` に `color` / `icon`
  （null = 既定）、`CategoryUpdate` で設定・解除。既定値は UI（`apps/desktop/src/categoryStyle.ts`）で決める
  （パレットの 8 色を大カテゴリの並び順に固定で割り当て、9 番目以降は中立色。アイコンは名前から推定）。
- **口座の残高**: マイグレーション 6 で `account_balances (account_id PK, as_of, amount)` を追加。
  `listAccountBalances()` が口座ごとの基準と現在残高を SQL で計算する（重複の組の集計外の側を除く）。
  `setAccountBalance` / `clearAccountBalance`。
- **手入力**: core の `manualEntry(input, id)` が入力を検証して `NormalizedEntry`（contentKey = `manual:<id>`）を作り、
  `addManualTransaction(repo, input, id)` が `importEntries`（取込元 `manual` / 「手入力」）に渡して振替ルールを適用する。
  既存の `importEntries` を使うのでリポジトリのポートは増やさない。
- **画面**: `DashboardView`（既定のページ）、`AccountsView`（口座と残高）、`PieChart`（SVG のドーナツ。扇の間に 2px の隙間、
  ホバーとフォーカスでツールチップ、表で見る）。グラフ画面のカテゴリ別の棒はカテゴリの色・アイコンを使い、負担者別を削除する。

## 影響するファイル

- core: `model.ts` `ports.ts` `index.ts` `importService.ts` `personRules.ts`（削除）`manualEntry.ts`（新規）
- storage-sqlite: `migrations.ts` `repository.ts`、テスト
- desktop: `App.tsx` `format.ts` `categoryStyle.ts`（新規）`views/*`、`e2e/smoke.mjs`
