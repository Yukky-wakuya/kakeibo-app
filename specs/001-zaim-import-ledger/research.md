# Research: 001 Zaim 取り込みと帳簿

## R1. SQLite へのアクセス方法

- **Decision**: フロントエンド（WebView）から `@tauri-apps/plugin-sql` を使う。リポジトリ実装は小さな
  `SqlDriver` インターフェース（`execute` / `select`）にのみ依存させ、テストでは Node 内蔵の
  `node:sqlite` で同じ SQL を実行する。
- **Rationale**: ロジックを TypeScript に集約でき（憲章: Rust 最小）、テストもブラウザなしで速い。
- **Alternatives**: Rust 側で rusqlite + Tauri コマンド（Rust コードが増える）、Drizzle ORM の sqlite-proxy
  （型安全だが層が増え、今の規模では過剰）。
- **注意**: plugin-sql は接続プールのため、複数文にまたがる BEGIN/COMMIT が同じ接続で実行される保証がない。
  一括取り込みは複数行 INSERT（1 文あたり数百行）で行い、1 文ごとの原子性に頼る。

## R2. 文字コード判別

- **Decision**: BOM があれば UTF-8。なければ `TextDecoder('utf-8', { fatal: true })` で試し、失敗したら
  `TextDecoder('shift_jis')` で読む。
- **Rationale**: Shift_JIS の日本語は UTF-8 として不正なバイト列になるため、厳格デコードで確実に判別できる。
  WebView2（Chromium）と Node 24（full-icu）の両方で `shift_jis` が使える。
- **Alternatives**: encoding-japanese（依存追加が不要になったため不採用）。

## R3. CSV パーサ

- **Decision**: RFC 4180（引用符・`""` エスケープ・引用内改行・CRLF/LF）の最小パーサを `csv-kit` に自作する。
- **Rationale**: 数十行で書け、書き出し（エスケープ）と対で性質ベーステスト（書いて読むと元に戻る）が書ける。
- **Alternatives**: Papaparse（高機能だが今回不要な機能が大半）。

## R4. 重複判定（冪等な取り込み）

- **Decision**: 生明細の同一性 = (取込元の種類, 内容キー, 出現順)。内容キーは 16 列の値を連結した文字列の
  SHA-256。出現順は 1 ファイル内で同じ内容キーが何回目に現れたか（1 始まり）。
- **Rationale**: Zaim CSV には行 ID がなく、完全に同じ内容の別取引が存在する（実データで確認）。
  出現順を含めれば、同じファイルの再取り込みは全件既存、2 行に増えたファイルでは 1 行だけ新規になる。
- **Alternatives**: 内容キーのみ（本物の同一取引が消える）、行番号（期間の異なるファイルでずれる）。
- **既知の限界**: 期間の境目で同一内容の取引の一部だけがファイルに含まれる場合は判定がずれうるが、
  Zaim の書き出しは日単位なので同日内で分断されない前提とする。

## R5. ハッシュ関数

- **Decision**: Web Crypto の `crypto.subtle.digest('SHA-256')`（WebView と Node の両方で使える）。

## R6. 負担者ルール

- **Decision**: 条件の対象 = 口座 / お店 / 大カテゴリ / 内訳 / メモのタグ / 品目、一致方法 = 完全一致 / 部分一致。
  並び順の先頭から最初に一致したルールを採用。手動設定（`person_manual = 1`）の取引には適用しない。
- **Rationale**: 利用者の実データでは、負担者が内訳名（「あずちゃんの食費」）、タグ（`#あずちゃん`）、
  口座・お店（名義の異なる Suica）に現れている。これらを網羅し、優先順位で衝突を解く。
- **タグ抽出**: メモ中の `#` に続く空白以外の文字列。

## R7. カテゴリの扱い

- **Decision**: 2 階層（大カテゴリ / 内訳）、種類（支出用 / 収入用）ごとに別の木とする。Zaim の内訳が `-` の
  行（収入など）は大カテゴリ自体に紐づける。
- **Rationale**: Zaim では「その他」が支出・収入の両方に存在し、同名でも別物。

## R8. UI 検証

- **Decision**: ロジックは Vitest で検証し、UI は Tauri アプリを起動して WebView2 のリモートデバッグ（CDP）に
  Playwright で接続するスモークテストで確認する。
- **Rationale**: 本物の WebView2 + plugin-sql で動くことを確認できる。
