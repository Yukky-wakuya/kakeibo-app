---
description: "Tasks for 004 重複と振替"
---

# Tasks: 重複と振替

- [x] T001 core: LinkKind に duplicate / transfer、TransferRule 型、ポート追加
- [x] T002 [P] core: `findDuplicatePairs` / `findTransferPairs` のテスト（例 + 性質）と実装
- [x] T003 core: `suggestDuplicates` / `suggestTransfers` / `linkDuplicate` / `linkTransfer` サービス
- [x] T004 storage: マイグレーション要素 4、振替ルール、1 件の振替組、ルール削除で組も消す
- [x] T005 [P] storage: 重複・振替の確定と集計のテスト（見本: `fixtures/mapped/rakuten-card.csv` × Zaim、銀行間振替）
- [x] T006 core: `importFile` で振替ルールを適用
- [x] T007 desktop: 「重複・振替」ページ（候補・ルール・組の一覧）、一覧のバッジ表示
- [x] T008 e2e・実データテスト・`pnpm check` / `pnpm test`
