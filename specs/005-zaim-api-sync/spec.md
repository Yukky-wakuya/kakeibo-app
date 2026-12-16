# Feature Specification: Zaim API との同期（取り込みと書き戻し）

**Feature Branch**: `005-zaim-api-sync`
**Created**: 2026-12-16
**Status**: Draft
**Input**: ロードマップ「Zaim API との同期（書き戻し）」。CSV を手で書き出さなくても Zaim の記録を取り込み、
Oiko で取り込んだ銀行・カードの明細を Zaim にも記録できるようにする。

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Zaim と接続する (Priority: P1)

利用者は Zaim の開発者サイトで登録したアプリのコンシューマキーとシークレットを入力し、ブラウザで Oiko の
アクセスを許可する。許可後に表示された URL（または oauth_verifier）を貼り付けると接続が完了する。
キーとトークンは Windows の資格情報マネージャーに保存され、DB やファイルには保存されない。

**Acceptance Scenarios**:

1. **Given** キーとシークレット、**When** 「Zaim で許可する」、**Then** 既定のブラウザで許可画面が開く。
2. **Given** 許可後の URL、**When** 貼り付けて確定、**Then** 接続済みになり、利用者名が表示される。
3. **Given** 接続済み、**When** 「接続を解除」、**Then** 資格情報マネージャーからトークンが消える。

### User Story 2 - Zaim から取り込む (Priority: P1)

期間を指定して Zaim の記録を取り込む。CSV の取り込みと同じく、何度取り込んでも二重にならない。

**Acceptance Scenarios**:

1. **Given** 接続済み・期間、**When** 取り込む、**Then** 期間内の記録がページ送りですべて取り込まれる。
2. **Given** 同じ期間をもう一度、**Then** 新規 0 件。
3. **Given** 削除済み（active ≠ 1）の記録、**Then** 取り込まない。
4. **Given** Oiko から書き戻した記録、**Then** 取り込み直さない。

### User Story 3 - Oiko の明細を Zaim に書き戻す (Priority: P2)

Zaim 以外から取り込んだ支出・収入のうち、まだ書き戻していないものを一覧で確認し、選んだものだけを Zaim に記録する。
カテゴリ・口座は名前で Zaim の項目に対応付け、対応しないものは理由を表示して書き戻さない。

**Acceptance Scenarios**:

1. **Given** カード CSV の明細、**When** 書き戻しの一覧、**Then** 対応付けの結果（カテゴリ・内訳・口座）と可否が表示される。
2. **Given** 選んで「Zaim に記録」、**When** 確認ダイアログで同意、**Then** 記録され、書き戻し済みになる。
3. **Given** 書き戻し済み、**Then** 一覧に再び出ない。
4. **Given** 照合・重複・振替で集計外の取引、**Then** 一覧に出ない（Zaim での二重計上を防ぐ）。

### Edge Cases

- API がエラーを返したら、その件で止めて、それまでに成功した件は書き戻し済みとして記録する。
- 通信や認証の失敗は日本語で表示する。トークンが無効なら再接続を促す。
- Zaim で後から編集された記録は、同じ ID のため取り込み済みとして扱う（更新は反映しない）。

## Requirements *(mandatory)*

- **FR-001**: OAuth 1.0a（HMAC-SHA1）で署名し、`api.zaim.net/v2` を呼ばなければならない。
- **FR-002**: 資格情報は OS の資格情報ストアにのみ保存しなければならない（憲章 VI）。
- **FR-003**: 取り込みは `/v2/home/money?mapping=1` をページ送りし、001 と同じ取り込み処理（冪等・カテゴリ補完・ルール適用）を通さなければならない。
- **FR-004**: 書き戻しは `/v2/home/money/payment` と `/income` を使い、利用者の確認なしに送ってはならない。
- **FR-005**: 書き戻した取引と Zaim の記録 ID の対応を保存し、二重に書き戻さない・取り込み直さない。
- **FR-006**: HTTP はアプリの Rust 側（tauri-plugin-http）から送り、許可する宛先は `api.zaim.net` のみとする。

## Success Criteria *(mandatory)*

- **SC-001**: 署名が OAuth 1.0a の公開されたテストベクタと一致する。
- **SC-002**: 模擬 HTTP で、接続・取り込み（ページ送り）・書き戻しがテストで通る。

## Assumptions

- 実際の Zaim アカウントでの動作確認は、利用者がキーを用意してから行う（開発中は模擬 HTTP で検証する）。
- コールバック URL は Zaim のアプリ登録で決めたものを設定画面で入力する（既定は `oob`）。
