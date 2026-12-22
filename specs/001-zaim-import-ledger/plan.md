# Implementation Plan: Zaim 取り込みと帳簿の閲覧・集計

**Branch**: `001-zaim-import-ledger` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

## Summary

Zaim の CSV（UTF-8 / Shift_JIS）を取り込み、生明細として保存したうえで帳簿の取引を作り、
一覧・月次集計（カテゴリ別・負担者別）・負担者ルール・カテゴリ編集・Zaim 形式の書き出しを提供する。
Tauri 2 のデスクトップアプリとし、ロジックは TypeScript の core パッケージに集約、
取込元と保存先はポートの背後のアダプターとして分離する。

## Technical Context

**Language/Version**: TypeScript 7（strict）、Node.js 24（開発・テスト）、Rust 1.100（Tauri シェルのみ）

**Primary Dependencies**: Tauri 2（`@tauri-apps/plugin-sql` / `plugin-dialog` / `plugin-fs`）、React 19、Vite 8

**Storage**: SQLite（アプリ: tauri-plugin-sql、テスト: Node 内蔵 `node:sqlite`）。共通の `SqlDriver` 経由で同じ SQL を実行する

**Testing**: Vitest、fast-check（性質ベース）、Playwright（WebView2 に CDP 接続するスモークテスト）

**Target Platform**: Windows 11（WebView2）

**Project Type**: desktop-app（pnpm モノレポ）

**Performance Goals**: 1 万行の取り込み 10 秒以内、ルール再適用 1 秒以内（1 万件）

**Constraints**: オフライン動作、データは PC 内のみ、浮動小数点で金額を扱わない

**Scale/Scope**: 取引 数万件、画面 5 枚程度（一覧・集計・取り込み・負担者・カテゴリ）

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原則 | 適合状況 |
|---|---|
| I. ポートとアダプター | core は I/O に依存しない。`Importer` / `Exporter` / `LedgerRepository` ポートを core に定義し、Zaim CSV と SQLite はアダプターパッケージ。dependency-cruiser で依存方向を CI 検査 ✅ |
| II. 生データ保全 | `raw_entries` は INSERT のみ。取引は別テーブル。内容キー + 出現順で冪等 ✅ |
| III. 金額の正確性 | 金額は整数円（`INTEGER`）。マイナス・0 を許容 ✅ |
| IV. Zaim 互換 | 取り込み→書き出しの往復を性質ベーステストで検証 ✅ |
| V. テストファースト | 各パッケージにテストを先に作成。匿名化したゴールデンサンプルを `fixtures/` に置く ✅ |
| VI. ローカルファースト | ネットワーク送信なし。実データはリポジトリ外 ✅ |
| VII. シンプルさ | ORM を使わず小さな SQL 層で実装。CSV パーサは RFC 4180 の最小実装を自作（性質テストで担保）✅ |

再確認（Phase 1 後）: data-model と contracts は上記に適合。違反なし。

## Project Structure

### Documentation (this feature)

```text
specs/001-zaim-import-ledger/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── ports.md          # core のポート（Importer / Exporter / LedgerRepository / SqlDriver）
│   └── zaim-csv.md       # Zaim CSV 形式の契約
└── tasks.md
```

### Source Code (repository root)

```text
packages/
├── core/                 # ドメインモデル・ポート・サービス（純粋 TS、依存なし）
│   └── src/{model,ports,services}/ + tests
├── csv-kit/              # 文字コード判別・RFC 4180 CSV 読み書き（汎用、将来の銀行 CSV でも再利用）
├── adapter-zaim-csv/     # Zaim CSV ⇄ 正規化明細（Importer / Exporter 実装）
└── storage-sqlite/       # LedgerRepository の SQLite 実装 + マイグレーション（SqlDriver 経由）
apps/
└── desktop/              # Tauri 2 + React。SqlDriver を tauri-plugin-sql で実装し、全体を組み立てる
    ├── src/              # React UI
    └── src-tauri/        # Rust シェル（プラグイン登録のみ）
fixtures/
└── zaim/                 # 匿名化したサンプル CSV（UTF-8 / Shift_JIS）
```

**Structure Decision**: pnpm workspaces のモノレポ。依存方向は `apps → adapters/storage → core`、
`adapter-zaim-csv → csv-kit` のみ許可。core と csv-kit は他パッケージに依存しない。

## Complexity Tracking

違反なしのため記載なし。
