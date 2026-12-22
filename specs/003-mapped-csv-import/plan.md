# Implementation Plan: 定義ファイル式の CSV 取り込み

**Branch**: `003-mapped-csv-import` | **Spec**: [spec.md](spec.md)

## Summary

新パッケージ `packages/adapter-mapped-csv` に、定義（`MappingDefinition`）から `Importer` を作る
`MappedCsvImporter` と、同梱の定義（presets）、画面用のプレビュー関数を置く。定義は
storage の `import_definitions` テーブルに JSON 文字列として保存する（core と storage は中身を知らない）。

## Constitution Check

| 原則 | 対応 |
|---|---|
| I | 新しい取込元はアダプターの追加だけ。core には定義の保存ポート（不透明な JSON）だけを足す |
| II | 生の列値を payload に保存。同一性は安定な列だけで計算 |
| III | 金額は整数円に正規化し、小数はエラー |
| V | 見本 CSV のゴールデンテスト、金額・日付解釈の性質テスト |

## Definition（JSON）

```jsonc
{
  "id": "rakuten-card", "name": "楽天カード", "account": "楽天カード",
  "columns": {
    "date": "利用日", "store": "利用店名・商品名", "holder": "利用者",
    "amount": "利用金額"                      // または "outflow" / "inflow"
  },
  "amountPositive": "expense",               // 符号付き 1 列のとき、正の値の意味
  "negative": "refund",                      // refund: マイナスの支出 / opposite: 逆の種類
  "holderSelf": ["本人"],                     // この値以外の利用者はメモに残す
  "signature": ["利用日", "利用店名・商品名", "利用金額"]  // 判別に使う見出し（省略時は columns 全部）
}
```

列名は完全一致、または `/…/` で正規表現。

## Storage

`CREATE TABLE import_definitions (id TEXT PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL)`

ポート: `listImportDefinitions / saveImportDefinition / deleteImportDefinition`、
`fillCategoriesFromHistory(batchId)`（取り込んだ取引のうちカテゴリのないものに、同じお店の最多カテゴリ）。
