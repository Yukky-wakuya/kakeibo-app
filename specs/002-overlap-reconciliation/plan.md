# Implementation Plan: 重複記録の結びつけ

**Branch**: `002-overlap-reconciliation` | **Spec**: [spec.md](spec.md)

## Summary

照合の探索は core の純粋関数（`reconcile.ts`）として実装し、保存は storage-sqlite に `reconcile_rules`・
`links`・`link_members` を追加する。集計からの除外は「組の使わない側」を SQL で判定する（取引の
`include_in_totals` は書き換えない）。画面は「照合」ページを追加する。

## Technical Context

001 と同じ（TypeScript 6 / React 19 / Tauri 2 / SQLite / Vitest + fast-check）。新しい依存は追加しない。

## Constitution Check

| 原則 | 対応 |
|---|---|
| I. ポートとアダプター | 探索は core の純粋関数。リポジトリのポートに組・ルールの操作を追加 |
| II. 生データの保存・優先の選択 | 生明細・取引の列は変更しない。組ごとに優先を選べる |
| III. 整数円 | 合計は整数の加算のみ |
| IV. Zaim 往復 | 組のない取引は従来どおりバイト一致。集計外の側だけ「集計に含めない」 |
| V. テストファースト | 探索の単体テスト・性質テスト、リポジトリのテスト、実データテスト |
| VII. 簡潔さ | 探索は件数上限付きの全探索。最適化はしない |

## Data Model（追加）

```sql
CREATE TABLE reconcile_rules (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL,
  detail_account_id INTEGER NOT NULL REFERENCES accounts(id),
  charge_account_id INTEGER NOT NULL REFERENCES accounts(id),
  charge_store_pattern TEXT NOT NULL DEFAULT '',
  window_days INTEGER NOT NULL DEFAULT 7,
  prefer TEXT NOT NULL CHECK (prefer IN ('detail','charge'))
);
CREATE TABLE links (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,            -- overlap（004 で duplicate / transfer を追加）
  counted_role TEXT NOT NULL,    -- この役割の取引だけ集計に入る（'none' なら全員外れる）
  rule_id INTEGER,               -- 作成元ルール（削除されても組は残る）
  created_at TEXT NOT NULL
);
CREATE TABLE link_members (
  link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
  transaction_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id),
  role TEXT NOT NULL
);
```

集計対象の判定: `t.include_in_totals = 1 AND NOT EXISTS (組の構成で role <> counted_role)`。

## Contracts（core）

- `findOverlapCandidates(details, charges, { windowDays, maxGroupSize })` → `OverlapCandidate[]`
  - 入力は未照合の取引のみ。0 円の明細は除外。各請求について、合計が一致する明細の組み合わせを
    （件数, 日付差の合計）の小さい順に探す。請求の日付順に貪欲に割り当て、同じ明細を二重に使わない。
  - 同点の別解がある場合は `ambiguous: true`。
- `LedgerRepository` 追加: `listReconcileRules / createReconcileRule / updateReconcileRule / deleteReconcileRule /
  listLinks / createLink / deleteLink / setLinkCountedRole`
- `suggestOverlaps(repo, rule)`（core サービス）: ルールに従って取引を読み、候補を返す。
- `LedgerRow.link`: `{ id, kind, role, counted } | null`

## Project Structure

```
packages/core/src/reconcile.ts          探索（純粋）
packages/core/src/reconcileService.ts   ルール → 候補
packages/storage-sqlite/src/migrations.ts  要素 2 を追加
packages/storage-sqlite/src/repository.ts  ルール・組・集計の除外
packages/adapter-zaim-csv/src/exporter.ts  集計外の側を「集計に含めない」
apps/desktop/src/views/ReconcileView.tsx   照合ページ
fixtures/zaim/overlap.csv                  重なりのサンプル（架空）
```
