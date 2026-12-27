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
const snapshot = () => page.evaluate(js("snapshot"));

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
expect(s.challenge && !s.user && !s.password, "追加の認証の画面を見分ける");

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
