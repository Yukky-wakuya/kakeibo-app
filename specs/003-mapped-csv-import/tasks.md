---
description: "Tasks for 003 定義ファイル式の CSV 取り込み"
---

# Tasks: 定義ファイル式の CSV 取り込み

- [x] T001 見本 CSV（架空）: `fixtures/mapped/rakuten-card.csv`（UTF-8 BOM）、`fixtures/mapped/rakuten-bank.csv`（Shift_JIS）、`fixtures/mapped/custom-bank.csv`（説明行・出金/入金 2 列）
- [x] T002 adapter-mapped-csv: 定義の型・検証、日付・金額の解釈（テスト先行・性質テスト）
- [x] T003 adapter-mapped-csv: `MappedCsvImporter`（見出し行の検出・判別・正規化）のゴールデンテストと実装
- [x] T004 adapter-mapped-csv: 同梱の定義（楽天カード・楽天銀行）
- [x] T005 adapter-mapped-csv: 画面用プレビュー `previewCsv`
- [x] T006 core/storage: 定義の保存ポートとマイグレーション要素 3、`fillCategoriesFromHistory`
- [x] T007 core: `importFile` で取り込み後にカテゴリを補う
- [x] T008 desktop: services で定義から importer を組み立て、取込形式の画面（一覧・作成・編集・プレビュー）
- [x] T009 e2e: 画面で形式を作り、CSV を取り込む
- [x] T010 `pnpm check` / `pnpm test`、CLAUDE.md 更新
