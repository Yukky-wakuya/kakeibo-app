---
description: "Tasks for 002 重複記録の結びつけ"
---

# Tasks: 重複記録の結びつけ

**Input**: `specs/002-overlap-reconciliation/`（spec.md, plan.md）
**Tests**: 憲章 V によりテストを先に書く。

## Phase 1: Setup

- [x] T001 重なりのサンプル `fixtures/zaim/overlap.csv` を作成（1:1・N:1・請求が先・許容幅外・金額不一致・0 円・同点の別解）

## Phase 2: Foundational

- [x] T002 core: 型（ReconcileRule, Link, LinkMember, OverlapCandidate）とポートを追加
- [x] T003 [P] core: `findOverlapCandidates` のテスト（例 + 性質: 候補の合計が一致・明細の重複なし・許容幅内）
- [x] T004 core: `findOverlapCandidates` を実装
- [x] T005 storage-sqlite: マイグレーション要素 2（reconcile_rules, links, link_members）

## Phase 3: US1 ルールと候補の確定 (P1) 🎯

- [x] T006 [P] [US1] storage-sqlite: ルール CRUD・組の作成と集計除外のテスト
- [x] T007 [US1] storage-sqlite: ルール CRUD・`createLink`・`listLinks`・集計の除外を実装
- [x] T008 [US1] core: `suggestOverlaps` サービスとテスト
- [x] T009 [US1] desktop: 照合ページ（ルール・候補・確定）

## Phase 4: US2 手動の結びつけ・解除・優先 (P1)

- [x] T010 [P] [US2] storage-sqlite: 解除・優先変更・二重所属の拒否のテスト
- [x] T011 [US2] storage-sqlite: `deleteLink`・`setLinkCountedRole` を実装
- [x] T012 [US2] desktop: 未照合の請求から手動で結びつける画面（差額表示）、組の一覧（優先切替・解除）

## Phase 5: US3 一覧と書き出し (P2)

- [x] T013 [P] [US3] `LedgerRow.link` と一覧の印、書き出しの「集計に含めない」のテスト
- [x] T014 [US3] 実装（repository・exporter・TransactionsView）

## Phase 6: Polish

- [x] T015 実データテスト（private/ がある場合のみ）: 金額一致の重なりがすべて候補になる・1 秒以内
- [x] T016 e2e スモークに照合の確認を追加、`pnpm check` / `pnpm test`、CLAUDE.md 更新
