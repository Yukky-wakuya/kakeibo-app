# Oiko — 開発ガイド（AI エージェント・人間共通）

Zaim 互換の Windows 向け家計簿アプリ。原則は `.specify/memory/constitution.md`（憲章）にあり、本書より優先する。

## コマンド

```powershell
pnpm install
pnpm check      # 型チェック（tsc）+ lint（Biome）+ 依存方向（dependency-cruiser）
pnpm test       # Vitest（全パッケージ）
pnpm dev        # アプリ起動（tauri dev）
pnpm --filter @oiko/desktop e2e   # 起動中のアプリに CDP 接続するスモークテスト（下記参照）
```

変更を終えたら `pnpm check` と `pnpm test` が通ることを必ず確認する。Rust を変えたときは `apps/desktop/src-tauri` で
`cargo fmt --check`・`cargo clippy --all-targets -- -D warnings`・`cargo test` も通す（CI でも検査する）。

## 構成と依存方向

```
packages/core              ドメイン型・ポート・サービス（純粋 TS。I/O 禁止）
packages/csv-kit           文字コード判別・CSV 読み書き（汎用）
packages/adapter-zaim-csv  Zaim CSV → 正規化明細（Importer）
packages/adapter-mapped-csv 定義（JSON）で銀行・カードの CSV を読む Importer と同梱の定義
packages/adapter-claude    CategoryClassifier・ReportWriter の Claude 実装（契約の枠 = Claude Code 経由、または API = 公式 SDK）
packages/adapter-slack     Notifier の Slack 実装（Incoming Webhook）
packages/adapter-rakuten-web 楽天のサイトの自動操作で「次に何をするか」を決める純粋関数（Pilot）
packages/adapter-shop-web  Amazon・楽天市場の購入履歴のたどり方（OrderPilot）と、注文 → 正規化明細
packages/storage-sqlite    LedgerRepository の SQLite 実装（SqlDriver 経由）。分野ごとに 1 ファイル（下記）
apps/desktop               Tauri 2 + React。アダプターの組み立ては src/services.ts のみ
```

画面側（`apps/desktop/src`）の置き場所:

```
views/       左の一覧から開く画面。1 画面 1 ファイル（大きくなったらフォルダにする）
components/  複数の画面で使う部品、または画面から切り出した部品
flows/       画面をまたぐ処理（取り込み → 分類、自動取得、週間レポート）
hooks/       useData（読み込み）・useAction（操作）・revision（変更の通知）
platform/    Tauri の呼び出し（DB・資格情報・専用の窓）
styles/      CSS。index.css の順に読み込む
```

- 保存層は `imports` / `transactions` / `accounts` / `categories` / `categoryRules` / `links` / `exclusions` / `settings` に分かれ、
  `createLedgerRepository(db)` が 1 つにまとめる。ポート（`core/src/ports.ts`）も同じ区切りで、メソッドは対応する側に足す。
- 画面からの操作は必ず `useAction` の `run` を通し、結果を `<Feedback>` に渡す（失敗を黙って捨てない・画面の更新を忘れない）。
- 金額の文字の解釈は `parseYen`（空は `null`、不正は `NaN`）、日付の計算は `core/src/dates.ts` を使い、画面で書き直さない。

- 依存は `apps → adapters/storage → core`、`adapter-zaim-csv → csv-kit` のみ。dependency-cruiser が CI で検査する。
- 新しい取込元（銀行・カード CSV、API）は `Importer` を実装する新パッケージとして追加し、`services.ts` に登録する。
  core の変更が必要になったらポート設計を見直す。

## 機能ごとの要点

- **照合（002・015）**: 照合・重複・振替は取引一覧で取引を選んで行う（`components/LinkPanel.tsx`）。組の作成は必ず core の
  `planLink`、相手の候補は `suggestPartners`（`linkService.ts`）。照合ルールは 015 で削除した（テーブルは残るが使わない）。
  探索は `packages/core/src/reconcile.ts`（純粋関数）。組は `links` / `link_members` に保存し、
  集計からの除外は SQL（`NOT_SUPPRESSED`）で判定する。取引の `include_in_totals` は書き換えない。
  「集計に入るか」は `isCounted(row)` で判定する。
- **重複・振替（004）**: 同じ組の仕組みに `duplicate`（first / second）と `transfer`（out / in、集計に使う役割は
  `none`）を追加。探索は `packages/core/src/pairing.ts`。片側だけの振替は 1 件の組で、手で作るか、
  振替ルール（取引一覧の `TransferRules`）が取り込みのたびに作る（`link_sources`）。
- **書き出し・Zaim API（005）は 008 で削除した**。`sync_links` テーブルは残るが使わない。Rust 側は SQL・自動起動・二重起動の防止
  （リリース版だけ）のプラグイン登録、資格情報ストア（`secrets.rs`）、Slack への送信（`slack.rs`）、Claude Code の呼び出し（`claude_code.rs`）、楽天・Amazon を開く専用の窓（`sync/`）
  だけを受け持つ。
- **ダッシュボード（007）**: 起動時の画面。手入力は core の `addManualTransaction` が取込元 `manual` の生明細として
  `importEntries` に渡す（`raw_entries` の不変性を保つ）。口座の残高は `account_balances` の基準 + 基準日より後の取引
  （入金先 +、支払元 −、重複の組の集計外の側は除く）。カテゴリの色・アイコンは大カテゴリに保存し、既定値は
  `apps/desktop/src/categoryStyle.ts` で決める。負担者の機能は 007 で削除した（テーブル・列は残るが使わない）。
- **口座の追加・削除（008）**: `createAccount` / `accountUsage` / `deleteAccount`。取引・照合ルール・振替ルールで
  使われている口座は移動先が必須で、それらを移動先へ付け替えてから消す（基準残高は消える）。
- **取込形式（003）**: CSV の形式追加はまず定義（`MappingDefinition`）で足りないか考える。同梱の定義は
  `packages/adapter-mapped-csv/src/presets.ts`、利用者の定義は `import_definitions` に JSON で保存し、
  `apps/desktop/src/importers.ts` で組み立てる（判別順: Zaim → 利用者 → 同梱）。
- **AI 分類（009）**: 分類の順は 分類ルール（`category_rules`）→ 過去の取引 → AI。AI の答えも「判断できない」
  （`category_id` が NULL）もルールとして固定し、同じお店を二度聞かない。取引のカテゴリを画面で変えるときは
  `updateTransaction` ではなく `assignCategory` を使う（ルールを覚えるため）。秘密でない設定は `settings` に置く。
- **自動取得（010）**: `apps/desktop/src/sync.ts` が専用の窓を動かし、届いた CSV を手動と同じ `importAndClassify` に渡す。
  押してよいボタンは `src-tauri/src/sync/snapshot.js` の規則だけ。パスワードは Rust だけが読み、画面側へ渡さない。
  パスワードの送信は 1 回の実行で 1 度だけ（口座のロックを防ぐ）。楽天銀行の合言葉認証（015）だけは、利用者が登録した答えを
  画面が出たときに 1 度だけ送る（`sync/passphrase.rs`・`passphrase.js`。答えは画面側へ返さない）。ほかの追加の認証は自動で進めない。
  銀行の明細の期間は空の欄にだけ入れる（`period.js`、期間は `downloadPeriod`）。スクリプトの確認は `node apps/desktop/e2e/sync-scripts.mjs`。サイトの変更で止まったときはまず snapshot.js を直す。

- **予算・並び（011）**: 予算は支出の大カテゴリの `categories.budget`（毎月同じ額）。使用状況は core の `budgetStatus`。
  左の一覧の並びは `settings` の `nav.order`。画面を足すときは `App.tsx` の `PAGES` に加えるだけでよい。ドラッグは
  ポインターイベントで作る（WebView2 では Tauri のファイルドロップが HTML5 のドラッグを横取りする）。
- **週間レポート（012）**: 判定・集計・本文は `packages/core/src/report.ts`、送信の記録は `apps/desktop/src/flows/report.ts`。
  本文は合計・支出の割り振り・予算オーバー・AI のコメントだけ（020）。割り振りはカテゴリごとに `owners.ts` の `ownerResolver` で決める
  （設定 `report.owners`）。
  数字はコードが書き、AI はコメントだけを書く。Slack への POST は Rust（`slack.rs`）が行い、Webhook の URL は画面側へ渡さない。
  通知先を増やすときは `Notifier` を実装したパッケージを足す。

- **整理（013）**: `raw_entries` だけあって取引のない明細（取り込みの中断）は、再取り込みのときに取引を作り直す。
  `LedgerRow.categoryKind` は取引の種類で決まり、未分類でも入る。振替ルールは半角カナ・長音の表記ゆれをそろえて比べる（`looseKey`）。
- **契約の枠での AI（014）**: 既定は `claude -p` で契約の利用枠を使う（設定 `ai.provider`）。組み立ては `flows/ai.ts`。
  失敗しても API には切り替えない。`claude_code.rs` の環境変数の除去・`--restricted --setting-sources ""`・
  `auth status` の確認は、知らないうちに API の料金がかかるのを防ぐためのものなので外さない。
  実物での確認は `cargo test -- --ignored`（契約の枠を少し使う）。
- **日付の修正・除外ルール（017）**: 日付は `updateTransaction` の `date` で直し、元の日付は `original_date` に残る。同一判定は
  `raw_entries` で行うので重複しない。除外ルールは集計のたびに SQL（`exclusions.ts` の `EXCLUSION_RULE_ID`）で判定し、
  お店の表記ゆれだけは取り込みのたびに `exclusion_rule_stores` へ展開しておく。
- **ダッシュボードの配置・取引一覧の編集（018）**: 配置の計算は `panelLayout.ts`（純粋関数）、操作は `components/PanelGrid.tsx`。
  パネルは受け取った大きさで情報の量を変える。ほかの画面から取引一覧へ絞り込んで移るには `useLedgerTarget`（`navigation.ts`）を使う。
  お店・品目も日付と同じく、元の値を `original_store` / `original_item` に残す。
- **通販の購入履歴（019）**: ページの読み取りは `src-tauri/src/sync/orders-*.js`（読むだけ。押さない）、進め方は `OrderPilot`。
  ログインは利用者だけが行い、ログイン情報は預からない。請求との結びつけは core の `linkOrders` で、相手が 1 つに決まるときだけ。
  通販の明細は `classifyByItem` により品目で分類する（SQL では `store` でなく `class_text` を使う）。商品名は設定 `ai.items` が
  オンのときだけ AI に送る。窓ごとに開けるサイトは `sync/mod.rs` の `domains` で決める。

## 規約

- 金額は整数円。浮動小数点で計算しない。マイナス・0 円の明細を捨てない。
- `raw_entries` は不変。利用者の編集は `transactions` にだけ反映する。
- スキーマ変更は `packages/storage-sqlite/src/migrations.ts` に新しい要素を追加する（既存要素は書き換えない）。
  1 つの要素は `SqlDriver.transaction` でまとめて適用し、途中で失敗したら全部取り消す。
- テストを先に書く。取込アダプターは `fixtures/` のゴールデンテストを持つ。
- 実在の明細・氏名・口座番号をコミットしない。実データは `private/`（git 管理外）に置けば
  ローカルでのみ往復テストが追加で走る。
- UI の文言は日本語。

## 開発の流れ（Spec Kit）

`/speckit-specify` → `/speckit-clarify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-implement` → `/speckit-converge`。
仕様・計画は `specs/NNN-*/`。ブランチは `develop` から `NNN-slug` で切る。

## e2e スモークテスト

1. `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` を設定して `pnpm dev`
2. `pnpm --filter @oiko/desktop e2e`

アプリは `?db=<名前>` で別 DB（`%APPDATA%\com.oiko.app\oiko-<名前>.db`）を使えるため、テストは本番の `oiko.db` を汚さない。

## 既知の注意点

- tauri-plugin-sql は接続プールのため、`TauriSqlDriver` で全 SQL を直列化している（並行書き込みで "database is locked" になる）。
- dependency-cruiser は TypeScript 7.0 の API に未対応のため、TypeScript は 6 系に固定している。
- アプリのアイコンは `apps/desktop/src-tauri/icons/source.svg` から `pnpm --filter @oiko/desktop tauri icon src-tauri/icons/source.svg`
  で生成する（Android・iOS 用の出力は不要なので消す）。アイコンだけを変えても Rust の再ビルドが走らず exe に古いアイコンが
  残るため、`tauri build` の前に `apps/desktop/src-tauri` で `cargo clean -p oiko --release` を実行する。
