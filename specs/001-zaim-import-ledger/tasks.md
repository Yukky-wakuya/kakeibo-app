---
description: "Tasks for 001 Zaim 取り込みと帳簿の閲覧・集計"
---

# Tasks: Zaim 取り込みと帳簿の閲覧・集計

**Input**: `specs/001-zaim-import-ledger/`（plan.md, spec.md, research.md, data-model.md, contracts/）
**Tests**: 憲章 V（テストファースト）によりテストを含む。各ストーリーのテストを先に書き、失敗を確認してから実装する。

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [x] T001 ルートに pnpm workspace を作成（`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.gitattributes`）
- [x] T002 [P] Biome を設定（`biome.json`）
- [x] T003 [P] Vitest をワークスペースで設定（`vitest.config.ts`）
- [x] T004 [P] dependency-cruiser で依存方向ルールを設定（`.dependency-cruiser.cjs`）
- [x] T005 [P] パッケージ骨格を作成: `packages/core`, `packages/csv-kit`, `packages/adapter-zaim-csv`, `packages/storage-sqlite`
- [x] T006 匿名化したサンプルを作成: `fixtures/zaim/sample-utf8.csv`, `fixtures/zaim/sample-sjis.csv`（同一内容行・マイナス・0 円・引用符・カンマを含む）

## Phase 2: Foundational

- [x] T007 [P] csv-kit: 文字コード判別のテストと実装（`packages/csv-kit/src/encoding.ts`）
- [x] T008 [P] csv-kit: RFC 4180 パーサ・ライターのテスト（性質ベース含む）と実装（`packages/csv-kit/src/csv.ts`）
- [x] T009 core: ドメイン型とポートを定義（`packages/core/src/model.ts`, `packages/core/src/ports.ts`）
- [x] T010 core: 内容キー計算と出現順付与のテストと実装（`packages/core/src/identity.ts`）
- [x] T011 storage-sqlite: `SqlDriver`、マイグレーション、Node 用テストドライバ（`packages/storage-sqlite/src/`）

**Checkpoint**: 基盤完了

## Phase 3: User Story 1 - Zaim CSV を取り込んで一覧で見る (P1) 🎯 MVP

- [x] T012 [P] [US1] adapter-zaim-csv: ゴールデンテスト（fixtures → 正規化明細）を作成
- [x] T013 [US1] adapter-zaim-csv: `ZaimCsvImporter` を実装（ヘッダー検証・行エラー報告）
- [x] T014 [P] [US1] storage-sqlite: 取り込みの冪等性テスト（再取り込み・同一内容行・増えた行）
- [x] T015 [US1] storage-sqlite: `importEntries`（口座・カテゴリ自動登録、複数行 INSERT）と `listTransactions`（絞り込み）を実装
- [x] T016 [US1] core: `importFile` サービス（Importer + Repository の組み立て）
- [x] T017 [US1] apps/desktop: Tauri 2 + React の骨格、plugin-sql による `SqlDriver` 実装
- [x] T018 [US1] apps/desktop: 取り込み画面と取引一覧画面

## Phase 4: User Story 2 - 月次集計 (P1)

- [x] T019 [P] [US2] storage-sqlite: 月次集計のテスト（集計除外・振替・残高調整の除外）
- [x] T020 [US2] storage-sqlite: `monthlySummary`（大カテゴリ別・内訳別・負担者別）を実装
- [x] T021 [US2] apps/desktop: 集計画面

## Phase 5: User Story 3 - 負担者とルール (P2)

- [x] T022 [P] [US3] core: 負担者ルール照合のテスト（優先順位・タグ・部分一致・手動優先）
- [x] T023 [US3] core: `resolvePerson` を実装（`packages/core/src/personRules.ts`）
- [x] T024 [US3] storage-sqlite: 負担者・ルールの CRUD と一括再適用、取引の手動負担者設定
- [x] T025 [US3] apps/desktop: 負担者・ルール画面、一覧での負担者変更

## Phase 6: User Story 4 - カテゴリ編集 (P2)

- [x] T026 [P] [US4] storage-sqlite: カテゴリ CRUD のテスト（名称変更の反映・削除時の移動先必須）
- [x] T027 [US4] storage-sqlite: カテゴリ CRUD と取引のカテゴリ変更を実装
- [x] T028 [US4] apps/desktop: カテゴリ画面、一覧でのカテゴリ変更

## Phase 7: User Story 5 - Zaim 形式で書き出す (P3)

- [x] T029 [P] [US5] adapter-zaim-csv: 往復テスト（取り込み → 書き出しで 16 列一致、性質ベース）
- [x] T030 [US5] adapter-zaim-csv: `ZaimCsvExporter` を実装
- [x] T031 [US5] apps/desktop: 書き出し（保存ダイアログ）

## Phase 8: Polish

- [x] T032 [P] `CLAUDE.md` に開発規約とコマンドを記載
- [x] T033 [P] README を更新（起動方法・構成）
- [x] T034 GitHub Actions（型チェック・lint・依存チェック・テスト）
- [x] T035 Tauri アプリのビルドと起動スモーク（CDP 経由の取り込み〜集計確認）

## Dependencies

- Phase 1 → Phase 2 → US1 → US2。US3・US4 は US1 完了後に並行可。US5 は US1 完了後いつでも可。
- [P] は別ファイルで依存のないタスク。
