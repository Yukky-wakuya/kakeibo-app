# Implementation Plan: 予算と並べ替え

- **core**: `budgetStatus`（純粋関数）。大カテゴリの予算と月次集計の `expenseByCategory` を突き合わせる。
- **storage-sqlite**: マイグレーション 8 で `categories.budget`（整数円、NULL = 予算なし）。`updateCategory` で検証して保存する。
- **desktop**: 「カテゴリ」の予算欄、ダッシュボードの予算カード、並び（`settings` の `nav.order`）。
  WebView2 では Tauri のファイルドロップが HTML5 のドラッグを横取りするため、ポインターイベントで実装する。

Constitution Check: I（計算は core）・III（整数円）・V（テスト先行）・VII（依存の追加なし）に適合。
