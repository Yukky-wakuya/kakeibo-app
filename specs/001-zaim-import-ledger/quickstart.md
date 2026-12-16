# Quickstart: 001 の動作確認

## 前提

- Node.js 24、pnpm、Rust（stable, MSVC）、Visual Studio Build Tools（C++）、WebView2

## セットアップとテスト

```powershell
pnpm install
pnpm check        # 型チェック + lint + 依存方向チェック
pnpm test         # 全パッケージのユニットテスト（Vitest）
```

期待結果: すべて成功。`fixtures/zaim/` のサンプルで取り込み・冪等性・往復書き出しのテストが通る。

## アプリの起動

```powershell
pnpm --filter @oiko/desktop tauri dev
```

## 手動確認シナリオ

1. 「取り込み」画面で `fixtures/zaim/sample-utf8.csv` を選ぶ → 新規件数が表示され、一覧に取引が並ぶ（US1）。
2. 同じファイルをもう一度取り込む → 新規 0 件（US1-2）。
3. `fixtures/zaim/sample-sjis.csv` を取り込む → 文字化けなし（US1-4）。
4. 「集計」画面で月を選ぶ → 収入・支出・差額、カテゴリ別・負担者別の内訳（US2）。
5. 「負担者」画面で負担者とルール（例: メモのタグ `あずちゃん`）を追加 → 一覧の負担者が変わる（US3）。
6. 「カテゴリ」画面でカテゴリを追加し、一覧で取引のカテゴリを変更 → 集計に反映（US4）。
7. 「書き出し」で期間を指定 → Zaim 形式の CSV が保存される（US5）。

## 自動スモークテスト（任意）

```powershell
pnpm --filter @oiko/desktop e2e   # アプリを起動し、WebView2 に CDP 接続して取り込み〜集計を確認
```
