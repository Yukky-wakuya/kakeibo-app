import type { Site } from "./sites";

/** ページから読み取った、操作に必要な最小限の情報（明細や残高は含めない） */
export interface Snapshot {
  url: string;
  ready: boolean;
  /** 見えている入力欄 */
  user: boolean;
  password: boolean;
  /** ワンタイムキー・合言葉などの追加の認証を求められている */
  challenge: boolean;
  /** 合言葉認証の画面（質問と答えの欄を見分けられたもの） */
  passphrase: boolean;
  /** 明細の期間の欄があり、空のまま */
  periodEmpty: boolean;
  /** 押してよいもの（種類ごとに最初の 1 つの番号） */
  loginLink: number | null;
  statementLink: number | null;
  csvLink: number | null;
}

export type Action =
  | { type: "wait" }
  | { type: "login" }
  | { type: "passphrase" }
  | { type: "period" }
  | { type: "click"; index: number }
  | { type: "goto"; url: string }
  | { type: "needUser"; reason: string; loginFailed?: boolean }
  | { type: "done" };

const SETTLE = 3_000;
const LOGIN_TIMEOUT = 15_000;
const CSV_TIMEOUT = 40_000;
const IDLE_TIMEOUT = 30_000;

/**
 * 次に何をするかを決める。ログインの送信は 1 回の実行で 1 度だけ（間違ったパスワードを繰り返すと
 * 口座がロックされるため）。合言葉認証は出たときだけ、登録された答えを 1 度だけ送る。
 * ほかの追加の認証は自動では突破せず、利用者に任せる。
 */
export class Pilot {
  private lastAction = Number.NEGATIVE_INFINITY;
  private lastProgress: number | null = null;
  private userSentAt: number | null = null;
  private passwordSentAt: number | null = null;
  private passphraseSentAt: number | null = null;
  private passphraseProblem: string | null = null;
  private loginLinkUsed = false;
  private statementUsed = false;
  private periodSent = false;
  private csvAt: number | null = null;
  private page = 0;
  private opened = false;
  private finished = false;
  downloads = 0;

  constructor(
    private readonly site: Site,
    private readonly hasCredentials: boolean,
    private readonly hasPassphrase = false,
  ) {}

  /** 合言葉を送れなかった（登録のない質問など）。この画面の続きは利用者に任せる */
  passphraseFailed(reason: string) {
    this.passphraseProblem = reason;
  }

  /** CSV を 1 つ受け取った */
  downloaded(now: number) {
    this.downloads++;
    this.page++;
    this.opened = false;
    this.csvAt = null;
    this.lastProgress = now;
    if (this.page >= this.site.pages.length) this.finished = true;
  }

  next(s: Snapshot | null, now: number): Action {
    if (this.finished) return { type: "done" };
    this.lastProgress ??= now;
    if (now - this.lastAction < SETTLE) return { type: "wait" };
    const act = (a: Action): Action => {
      this.lastAction = now;
      this.lastProgress = now;
      return a;
    };

    if (s?.ready) {
      if (s.passphrase) return this.passphrase(now, act);
      if (s.challenge) {
        this.lastProgress = now;
        return { type: "needUser", reason: "追加の認証が必要です。画面で認証を済ませてください" };
      }
      if (s.password || s.user) return this.login(s, now, act);
      if (s.csvLink !== null && this.onPage(s)) {
        if (this.csvAt === null) {
          if (s.periodEmpty) {
            if (this.periodSent) return this.stuck("期間を入力できませんでした。画面で期間を入れてください");
            this.periodSent = true;
            return act({ type: "period" });
          }
          this.csvAt = now;
          return act({ type: "click", index: s.csvLink });
        }
        if (now - this.csvAt < CSV_TIMEOUT) return { type: "wait" };
        return this.stuck("CSV が届きません。画面で期間などを確かめて CSV をダウンロードしてください");
      }
      const target = this.site.pages[this.page];
      if (target && !this.opened && this.isMember(s.url)) {
        this.opened = true;
        // すでに目的のページにいれば開き直さない
        if (s.url !== target) return act({ type: "goto", url: target });
      }
      if (!target && s.statementLink !== null && !this.statementUsed) {
        this.statementUsed = true;
        return act({ type: "click", index: s.statementLink });
      }
      if (s.loginLink !== null && !this.loginLinkUsed && this.passwordSentAt === null) {
        this.loginLinkUsed = true;
        return act({ type: "click", index: s.loginLink });
      }
    }
    if (now - this.lastProgress < IDLE_TIMEOUT) return { type: "wait" };
    return this.stuck("自動で進めませんでした。画面を操作して CSV をダウンロードしてください");
  }

  private passphrase(now: number, act: (a: Action) => Action): Action {
    if (!this.hasPassphrase || this.passphraseProblem) {
      this.lastProgress = now;
      const why = this.passphraseProblem ?? "合言葉が登録されていません";
      return {
        type: "needUser",
        reason: `${why}。「自動取得」で登録するか、画面で合言葉を入力してください`,
      };
    }
    if (this.passphraseSentAt === null) {
      this.passphraseSentAt = now;
      return act({ type: "passphrase" });
    }
    if (now - this.passphraseSentAt < LOGIN_TIMEOUT) return { type: "wait" };
    return {
      type: "needUser",
      loginFailed: true,
      reason: "合言葉の認証が終わりませんでした。登録した内容を確かめるか、画面で認証してください",
    };
  }

  private login(s: Snapshot, now: number, act: (a: Action) => Action): Action {
    if (!this.hasCredentials) {
      this.lastProgress = now;
      return { type: "needUser", reason: "画面でログインしてください" };
    }
    const sentAt = s.password ? this.passwordSentAt : this.userSentAt;
    if (sentAt === null) {
      if (s.password) this.passwordSentAt = now;
      else this.userSentAt = now;
      return act({ type: "login" });
    }
    if (now - sentAt < LOGIN_TIMEOUT) return { type: "wait" };
    return {
      type: "needUser",
      loginFailed: true,
      reason: "ログインできませんでした。ログイン情報を確かめるか、画面でログインしてください",
    };
  }

  /** 1 つでも CSV を取れていれば、残りのページで止まっても成功とする */
  private stuck(reason: string): Action {
    return this.downloads > 0 ? { type: "done" } : { type: "needUser", reason };
  }

  /** ページを順に開くサイトでは、目的のページを開いてから CSV を押す */
  private onPage(s: Snapshot) {
    const target = this.site.pages[this.page];
    return !target || s.url === target || (this.opened && this.isMember(s.url));
  }

  private isMember(url: string) {
    const target = this.site.pages[0];
    return target !== undefined && new URL(url).host === new URL(target).host && url.includes("/members/");
  }
}
