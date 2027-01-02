import { describe, expect, it } from "vitest";
import { Pilot, SITES, type Site, type Snapshot } from "../src";

const card = SITES.find((s) => s.id === "rakuten-card") as Site;
const bank = SITES.find((s) => s.id === "rakuten-bank") as Site;
const page = (p: Partial<Snapshot>): Snapshot => ({
  url: "https://fes.rakuten-bank.co.jp/",
  ready: true,
  user: false,
  password: false,
  challenge: false,
  passphrase: false,
  periodEmpty: false,
  loginLink: null,
  statementLink: null,
  csvLink: null,
  ...p,
});

describe("Pilot", () => {
  it("楽天銀行: ログイン → 入出金明細 → CSV → 完了", () => {
    const p = new Pilot(bank, true);
    expect(p.next(null, 0)).toEqual({ type: "wait" });
    expect(p.next(page({ user: true, password: true, loginLink: 0 }), 1000)).toEqual({ type: "login" });
    expect(p.next(page({ statementLink: 4 }), 2000)).toEqual({ type: "wait" });
    expect(p.next(page({ statementLink: 4 }), 5000)).toEqual({ type: "click", index: 4 });
    expect(p.next(page({ statementLink: 4, csvLink: 7 }), 9000)).toEqual({ type: "click", index: 7 });
    expect(p.next(page({ csvLink: 7 }), 15000)).toEqual({ type: "wait" });
    p.downloaded(16000);
    expect(p.next(page({ csvLink: 7 }), 16001)).toEqual({ type: "done" });
  });

  it("楽天カード: 2 段のログインの後、2 か月分を順に取る", () => {
    const p = new Pilot(card, true);
    const login = "https://login.account.rakuten.com/sso";
    expect(p.next(page({ url: "https://www.rakuten-card.co.jp/e-navi/", loginLink: 1 }), 0).type).toBe(
      "click",
    );
    expect(p.next(page({ url: login, user: true }), 4000)).toEqual({ type: "login" });
    expect(p.next(page({ url: login, password: true }), 8000)).toEqual({ type: "login" });
    const top = "https://www.rakuten-card.co.jp/e-navi/members/index.xhtml";
    expect(p.next(page({ url: top }), 12000)).toEqual({ type: "goto", url: card.pages[0] });
    expect(p.next(page({ url: card.pages[0], csvLink: 2 }), 16000)).toEqual({ type: "click", index: 2 });
    p.downloaded(17000);
    expect(p.next(page({ url: card.pages[0], csvLink: 2 }), 20000)).toEqual({
      type: "goto",
      url: card.pages[1],
    });
    expect(p.next(page({ url: card.pages[1], csvLink: 2 }), 24000)).toEqual({ type: "click", index: 2 });
    p.downloaded(25000);
    expect(p.next(null, 25001)).toEqual({ type: "done" });
  });

  it("パスワードは 1 度しか送らない", () => {
    const p = new Pilot(bank, true);
    const s = page({ user: true, password: true });
    expect(p.next(s, 0)).toEqual({ type: "login" });
    for (let t = 1000; t < 600_000; t += 1000) expect(p.next(s, t).type).not.toBe("login");
    expect(p.next(s, 600_000)).toMatchObject({ type: "needUser", loginFailed: true });
  });

  it("追加の認証は利用者に任せ、済んだら続ける", () => {
    const p = new Pilot(bank, true);
    expect(p.next(page({ challenge: true, csvLink: 3 }), 0).type).toBe("needUser");
    expect(p.next(page({ statementLink: 3 }), 120_000)).toEqual({ type: "click", index: 3 });
  });

  // 口座番号などの欄はログインの欄と見分けにくいため、user・challenge が立っていても合言葉を先に扱う
  const ask = page({ passphrase: true, challenge: true, user: true });

  it("合言葉認証が出たら登録した答えを送って続ける。出なければそのまま進む", () => {
    const p = new Pilot(bank, true, true);
    expect(p.next(page({ user: true, password: true }), 0)).toEqual({ type: "login" });
    expect(p.next(ask, 4000)).toEqual({ type: "passphrase" });
    expect(p.next(ask, 8000)).toEqual({ type: "wait" });
    expect(p.next(page({ statementLink: 3 }), 9000)).toEqual({ type: "click", index: 3 });
  });

  it("合言葉は 1 度しか送らない", () => {
    const p = new Pilot(bank, true, true);
    expect(p.next(ask, 0)).toEqual({ type: "passphrase" });
    for (let t = 1000; t < 600_000; t += 1000) expect(p.next(ask, t).type).not.toBe("passphrase");
    expect(p.next(ask, 600_000)).toMatchObject({ type: "needUser", loginFailed: true });
  });

  it("合言葉の登録がない・質問が未登録なら利用者に任せ、済んだら続ける", () => {
    expect(new Pilot(bank, true).next(ask, 0)).toMatchObject({ type: "needUser" });
    const p = new Pilot(bank, true, true);
    p.next(ask, 0);
    p.passphraseFailed("質問「X」が登録されていません");
    const action = p.next(ask, 4000);
    expect(action).toMatchObject({ type: "needUser", reason: expect.stringContaining("質問「X」") });
    expect(action).not.toHaveProperty("loginFailed");
    expect(p.next(page({ statementLink: 3 }), 120_000)).toEqual({ type: "click", index: 3 });
  });

  it("期間の欄が空なら、入れてから CSV を押す。入らなければ利用者に任せ、済んだら続ける", () => {
    const p = new Pilot(bank, true);
    expect(p.next(page({ csvLink: 1, periodEmpty: true }), 0)).toEqual({ type: "period" });
    expect(p.next(page({ csvLink: 1 }), 4000)).toEqual({ type: "click", index: 1 });
    const q = new Pilot(bank, true);
    q.next(page({ csvLink: 1, periodEmpty: true }), 0);
    expect(q.next(page({ csvLink: 1, periodEmpty: true }), 4000).type).toBe("needUser");
    expect(q.next(page({ csvLink: 1 }), 60_000)).toEqual({ type: "click", index: 1 });
  });

  it("ログイン情報がなければ利用者のログインを待つ", () => {
    const p = new Pilot(bank, false);
    expect(p.next(page({ user: true, password: true }), 0).type).toBe("needUser");
  });

  it("進めないとき・CSV が届かないときは利用者に頼む", () => {
    const p = new Pilot(bank, true);
    expect(p.next(page({}), 0).type).toBe("wait");
    expect(p.next(page({}), 31_000).type).toBe("needUser");
    const q = new Pilot(bank, true);
    expect(q.next(page({ csvLink: 1 }), 0).type).toBe("click");
    expect(q.next(page({ csvLink: 1 }), 41_000).type).toBe("needUser");
  });

  it("2 か月目が取れなくても 1 つ取れていれば完了", () => {
    const p = new Pilot(card, true);
    expect(p.next(page({ url: card.pages[0], csvLink: 2 }), 0).type).toBe("click");
    p.downloaded(1000);
    expect(p.next(page({ url: card.pages[0] }), 5000).type).toBe("goto");
    expect(p.next(page({ url: card.pages[1] }), 40_000)).toEqual({ type: "done" });
  });
});
