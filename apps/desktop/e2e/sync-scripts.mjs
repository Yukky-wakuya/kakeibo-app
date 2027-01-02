// 自動取得（010）のスクリプトを模擬ページで確かめる（外部のサイトには接続しない）。
// 実行: node e2e/sync-scripts.mjs（Microsoft Edge が必要）
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const js = (name) => readFileSync(new URL(`../src-tauri/src/sync/${name}.js`, import.meta.url), "utf8");
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage();
function expect(cond, message) {
  if (!cond) throw new Error(`失敗: ${message}`);
  console.log(`✓ ${message}`);
}
const passphrase = (args) => js("passphrase").replace("__ARGS__", () => JSON.stringify(args));
const period = (args) => js("period").replace("__ARGS__", () => JSON.stringify(args));
const snapshot = () =>
  page.evaluate(
    js("snapshot")
      .replace("__PASSPHRASE__", () => passphrase(null))
      .replace("__PERIOD__", () => period(null)),
  );

async function mock(html) {
  await page.unroute("https://mock.test/**");
  await page.route("https://mock.test/**", (r) =>
    r.fulfill({ contentType: "text/html; charset=utf-8", body: html }),
  );
  await page.goto("https://mock.test/");
}

await mock(`<a href="#" onclick="window.hit='振込'">振込</a><a href="#" onclick="window.hit='明細'">入出金明細</a>
  <p>普通預金 残高 1,234 円</p><a href="#" onclick="window.hit='CSV'">ＣＳＶダウンロード</a>`);
let s = await snapshot();
expect(s.statementLink === 1 && s.csvLink === 2 && s.loginLink === null, "明細と CSV のボタンを見分ける");
expect(!JSON.stringify(s).includes("1,234"), "残高を読み取らない");
await page.evaluate(js("click").replace("__INDEX__", "0"));
expect((await page.evaluate("window.hit")) === undefined, "許していないボタン（振込）は押さない");
await page.evaluate(js("click").replace("__INDEX__", "2"));
expect((await page.evaluate("window.hit")) === "CSV", "CSV のボタンを押す");

await mock(`<p>ワンタイムキーを入力してください</p><input name="otp"><button>次へ</button>`);
s = await snapshot();
expect(s.challenge && !s.user && !s.password && !s.passphrase, "追加の認証の画面を見分ける");

// 楽天銀行の合言葉認証（015）。実際の画面の文言に合わせた模擬ページ
const question = (n, text) => `<div><h3>質問${n}</h3><p>${text}</p><h3>合言葉${n}</h3>
  <input name="FORM:LOGIN_WORD${n}"><p><span>全角ひらがな</span> 2文字～30文字</p></div>`;
const passphrasePage = (questions) => `<header><input name="search" placeholder="検索"></header>
  <h1>合言葉認証</h1><p>ご本人確認のため、以下の認証情報を入力してください。<br>お客さまのご利用環境によっては、複数の合言葉を入力していただく場合があります。</p>
  <a href="#">合言葉認証とは</a>
  <form onsubmit="window.count=(window.count??0)+1;window.sent=[...this.querySelectorAll('input')].map((e)=>e.value);return false">
  <h3>支店番号</h3><input name="FORM:LOGIN_BRANCH"><p>3桁半角数字</p>
  <h3>口座番号</h3><input name="FORM:ACCOUNT"><p>7桁半角数字</p>
  <b>支店番号と口座番号がご不明な方</b><p>・支店番号と口座番号はキャッシュカードに記載されています。</p>
  ${questions}<button>認証する</button></form>`;
const host = "mock.test";
const args = { host, branch: "001", account: "1234567", answers: { "好きな飲み物は?": "むぎちゃ" } };
await mock(passphrasePage(question("", "好きな飲み物は？")));
s = await snapshot();
expect(s.passphrase, "合言葉認証の画面を見分ける");
expect(
  JSON.stringify(await page.evaluate(passphrase(null))) === '["好きな飲み物は?"]',
  "合言葉の質問を読み取る",
);
expect(
  (await page.evaluate(passphrase({ ...args, host: "other.test" }))) === false,
  "違うサイトには入れない",
);
expect((await page.evaluate(passphrase({ ...args, answers: {} }))) === false, "答えのない質問には送らない");
expect((await page.inputValue('[name="FORM:ACCOUNT"]')) === "", "送らないときは口座番号も入れない");
await page.evaluate(passphrase(args));
await page.waitForFunction("window.sent");
expect(
  (await page.evaluate("window.sent.join()")) === "001,1234567,むぎちゃ" &&
    (await page.evaluate("window.count")) === 1,
  "支店番号・口座番号・合言葉を入れて 1 度だけ送る",
);
await mock(passphrasePage(question(1, "ペットの名前は？") + question(2, "好きな色は？")));
expect(
  (await page.evaluate(passphrase(null)))?.join() === "ペットの名前は?,好きな色は?",
  "複数の合言葉を聞かれても見分ける",
);

// 楽天銀行の明細のダウンロード画面（016）。実際の画面の文言に合わせた模擬ページ
const periodPage = `<header><input name="search"></header><p>合言葉の設定はこちら。キャンペーンは 2026/11/30 まで</p>
  <p>照会期間は、<b>口座開設日から 2027/01/01</b> までご指定可能です。</p>
  <table><tr><th>照会期間</th><td>開始日 <input name="LOGIN:FROM" placeholder="例 2027/01/01"><img alt="">
  ～ 終了日 <input name="LOGIN:TO" placeholder="例 2027/01/01"><br>
  <label><input type="checkbox">開始日を口座開設日に指定する</label></td></tr></table>
  <a href="#">CSV形式でダウンロード</a><a href="#">PDF形式でダウンロード</a>`;
const dates = () => page.evaluate("[...document.querySelectorAll('[name^=LOGIN]')].map((e)=>e.value).join()");
await mock(periodPage);
s = await snapshot();
expect(
  s.periodEmpty && s.csvLink === 0 && !s.challenge && !s.user,
  "期間の欄が空のダウンロード画面を見分ける",
);
await page.evaluate(period({ host, from: "2026-12-01", to: "2027-01-05" }));
expect((await dates()) === "2026/12/01,2027/01/01", "期間を入れる（画面に書かれた上限は超えない）");
expect(!(await snapshot()).periodEmpty, "入れた後は空と見なさない");
await mock(periodPage);
await page.fill('[name="LOGIN:FROM"]', "2026/10/01");
await page.evaluate(period({ host, from: "2026-12-01", to: "2026-12-31" }));
expect((await dates()) === "2026/10/01,2026/12/31", "利用者が入れた日付は変えない");

await page.evaluate("document.body.remove()");
expect((await snapshot()) === null, "ページの切り替え中（本文がまだない）は読まずに待つ");

await mock(`<form onsubmit="window.sent=[this.u.value,this.p.value];return false">
  <input name="u" id="user_id"><input name="p" type="password"><button>ログイン</button></form>`);
await page.evaluate(
  js("login").replace("__CREDENTIALS__", JSON.stringify({ user: "u1", password: `p"'</script>` })),
);
await page.waitForFunction("window.sent");
expect(
  (await page.evaluate("window.sent[1]")) === `p"'</script>`,
  "ログイン情報を入れて送る（記号を含んでも壊れない）",
);

await browser.close();
