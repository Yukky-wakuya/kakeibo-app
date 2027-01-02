# Implementation Plan: AI を Claude の契約の枠で使う

- **packages/adapter-claude**: 1 往復の呼び出しを `ClaudeClient`（interface）にし、API 用の `ClaudeApiClient` と、
  Claude Code 用の `ClaudePlanClient` を分ける。分類とレポートはどちらでも同じ指示・同じ検査で動く。
- **Rust `claude_code.rs`**: Claude Code を探し、`claude auth status` で契約のログインと確かめてから `claude -p` を
  1 回実行する。出力の解釈は TypeScript で行う。
- **desktop**: `flows/ai.ts` が設定（`ai.provider`）に合う `ClaudeClient` を組み立てる。

## 料金をかけないための守り

1. `ANTHROPIC_*`・`CLAUDE*` の環境変数を渡さない（`CLAUDE_CONFIG_DIR` を除く）。`-p` では API キーが契約より優先されるため。
2. `--restricted --setting-sources ""` で設定ファイルを読ませない。`env` や `apiKeyHelper` で API キーを指定できるため。
   `--safe-mode` だけでは設定ファイルの API キーが使われることを、2.1.355 で確かめた。
3. 毎回 `authMethod` が `claude.ai` であることを確かめ、違えば止める。

`--bare` は契約のログインを読まないため使わない。道具（`--tools ""`）・拡張・会話の保存も止める。

Constitution Check: I（ポートは変えない）・V・VI に適合。VII: 依存の追加は tokio の直接利用（Tauri が既に使っている版）だけ。
プロセスの起動は Rust でしかできないため、Rust 側はその分だけ増える。
