# Implementation Plan

- **core**: `linkService.ts`（`planLink`・`likelyCharge`・`suggestPartners`）。探索の純粋関数（`pairing.ts`・`reconcile.ts`）はそのまま使う。
- **storage-sqlite**: 取引の絞り込みに `linked`・`linkId`。照合ルールの操作を削除（スキーマは変えない）。
- **adapter-rakuten-web**: `Snapshot.passphrase` と `Action` の `passphrase`。
- **Rust**: `sync/passphrase.rs`（登録・照合・送信）と `passphrase.js`（欄の見分けと入力。`snapshot.js` にも埋め込む）。
- **desktop**: `LinkPanel`・`TransferRules`、自動取得の登録欄、カテゴリの見出し。

Constitution Check: I・II（組は取引と別の層）・V・VI（資格情報は OS のストア）・VII（使わない照合ルールを消す）に適合。
