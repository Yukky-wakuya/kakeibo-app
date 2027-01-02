# Feature Specification: AI を Claude の契約の枠で使う

**Feature Branch**: `014-claude-plan`
**Created**: 2027-01-02
**Status**: Implemented
**Input**: AI の自動分類で API を使うと追加料金がかかるため、Claude に登録している分だけで使えるようにする。

## User Stories

### US1 - 契約の枠で分類する (P1)

1. 既定では、この PC の Claude Code を通して契約（Pro・Max など）の利用枠で分類する。API キーはいらない。
2. 週間レポートのコメントも同じ設定で動く。
3. 契約の枠が使えないとき（未ログイン・上限）は理由を出して止まる。登録済みの API キーがあっても切り替えない。
   取り込み自体は失敗しない。Claude Code が入っていなければ、AI を使わずに取り込む。
4. Claude Code が API キーなど契約以外の認証を使う状態なら、料金がかからないよう呼び出さない。

### US2 - 使い方を選ぶ (P2)

1. 「AI 分類」画面で「契約の枠」と「Claude API」を選べる。契約の枠では、使える状態かどうかを表示する。

## 前提と制約

- Claude Code のインストールと、契約のアカウントでのログインが必要。枠は claude.ai・Claude Code と共通。
- Claude の設定で追加の利用をオンにしていると、枠を超えた分に料金がかかりうる。Oiko からは止められないため画面に書く。
- 利用者本人が、自分の PC で自分の契約を使うためのもの。Oiko はログインの情報を読まず、保存もしない。
  他人に配る製品では、契約の枠を使う処理を組み込む前に Anthropic の規約（code.claude.com/docs/en/legal-and-compliance）を確かめる。

## プライバシー（憲章 VI）

- 送る内容は 009・012 と同じ。会話は PC に保存しない。内容は標準入力で渡し、引数には載せない。
