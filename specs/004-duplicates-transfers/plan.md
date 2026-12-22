# Implementation Plan: 重複と振替

**Branch**: `004-duplicates-transfers` | **Spec**: [spec.md](spec.md)

## Summary

002 の組（`links`）に種類 `duplicate`（役割 `first` / `second`）と `transfer`（役割 `out` / `in`、
集計に使う役割は `none`）を足す。探索は core の純粋関数 `findDuplicatePairs` / `findTransferPairs`。
片側だけの振替は 1 件の `transfer` 組（ルールが作る）で表す。

## Data Model（追加）

```sql
CREATE TABLE transfer_rules (
  id INTEGER PRIMARY KEY,
  store_pattern TEXT NOT NULL,
  account_id INTEGER REFERENCES accounts(id)
);
CREATE TABLE link_sources (link_id INTEGER PRIMARY KEY, transfer_rule_id INTEGER NOT NULL);
```

ルールの削除時は `link_sources` でそのルールが作った組を消す。

## Ports（追加）

`listTransferRules / createTransferRule / deleteTransferRule / applyTransferRules`。`createLink` は
`transfer` に限り 1 件の組を許す。`importFile` は取り込み後に `applyTransferRules` を呼ぶ。
