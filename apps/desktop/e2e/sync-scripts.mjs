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

// 通販の購入履歴（019）。公開されている解析の例に合わせた模擬ページ（実際のサイトでは未確認）
async function shop(name, url, html) {
  await page.unrouteAll();
  await page.route("**/*", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: html }));
  await page.goto(url);
  return page.evaluate(js(`orders-${name}`).replace("__COMMON__", () => js("orders-common")));
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const AMAZON = "https://www.amazon.co.jp";
const card = (id, date, total, more = "") => `<div class="order-card js-order-card"><div class="order-header">
  <span>注文日</span><span>${date}</span><span>合計</span><span>${total}</span><span>お届け先</span><a>山田 花子</a>
  <div class="yohtmlc-order-id"><span>注文番号</span> <span>${id}</span></div></div>${more}
  <div class="yohtmlc-product-title"><a href="/dp/B0">単3電池　20本</a></div><a>商品をキャンセル</a></div>`;
let o = await shop(
  "amazon",
  `${AMAZON}/your-orders/orders`,
  `<p>3件の注文</p>${card("250-1234567-1234567", "2026年12月5日", "￥1,980", "<p>12月7日にお届け済み</p>")}
  ${card("D01-1234567-1234567", "2026年12月4日", "￥500")}${card("250-1234567-0000000", "2026年12月3日", "", "<p>キャンセル済み</p>")}
  <ul class="a-pagination"><li class="a-last"><a href="#">次へ</a></li></ul>`,
);
expect(
  o.kind === "list" && o.hasNext && o.orders.length === 2 && o.orders[1].cancelled && !o.orders[0].cancelled,
  "Amazon の注文の一覧を読む（デジタル注文は除き、キャンセルを見分ける）",
);
expect(
  same([o.orders[0].date, o.orders[0].total, o.orders[0].titles], ["2026-12-05", 1980, ["単3電池 20本"]]),
  "Amazon の注文日・合計・商品名を読む",
);
expect(!JSON.stringify(o).includes("花子"), "Amazon のお届け先を読み取らない");
o = await shop(
  "amazon",
  `${AMAZON}/gp/your-account/order-details?orderID=250-1234567-1234567`,
  `<div data-component="orderId">注文番号 250-1234567-1234567</div><div data-component="purchasedItems">
  <div class="a-fixed-left-grid"><div data-component="itemTitle"><a>電池</a></div><span class="od-item-view-qty">2</span>
  <div data-component="unitPrice"><span class="a-price a-text-price"><span class="a-offscreen">￥1,000</span><span aria-hidden="true">￥1,000</span></span></div></div>
  <div class="a-fixed-left-grid"><div data-component="itemTitle"><a>本</a></div><div data-component="unitPrice">￥800</div></div></div>
  <div data-component="orderSubtotals"><div class="a-row"><span>商品の小計：</span><span>￥2,800</span></div>
  <div class="a-row"><span>注文合計：</span><span>￥2,800</span></div><div class="a-row"><span>Amazonポイント：</span><span>-￥300</span></div>
  <div class="a-row"><span>ご請求額：</span><span>￥2,500</span></div></div>`,
);
expect(
  o.id === "250-1234567-1234567" &&
    o.total === 2500 &&
    same(
      o.items.map((i) => [i.name, i.price, i.quantity]),
      [
        ["電池", 1000, 2],
        ["本", 800, 1],
      ],
    ),
  "Amazon の注文の詳細（商品・数量・ポイントを引いた請求額）を読む",
);
o = await shop("amazon", `${AMAZON}/ap/signin`, "<form><input type=email></form>");
expect(o.kind === "login", "Amazon のログイン画面を見分ける");
o = await shop(
  "amazon",
  `${AMAZON}/your-orders/orders`,
  `<p>1件の注文</p><div class="order-card">新しい作りの注文</div>`,
);
expect(o.kind === "other", "読めない注文があれば、注文なしとは見なさない");

const ICHIBA = "https://order.my.rakuten.co.jp/purchase-history";
o = await shop(
  "rakuten",
  `${ICHIBA}/order-list`,
  `<div><p>注文日：2026/12/5(土)</p><p>注文番号：111-20261205-0000000001</p><a aria-label="注文詳細" href="${ICHIBA}/?order_number=111-20261205-0000000001">注文詳細</a></div>
  <div><p>注文日：2026/12/3(木) 注文番号：b-1</p><a aria-label="注文詳細" href="https://books.rakuten.co.jp/mypage/delivery/status?order_number=b-1">注文詳細</a></div>
  <button aria-label="next" disabled></button>`,
);
expect(
  !o.hasNext &&
    same(
      o.orders.map((x) => [x.id, x.date]),
      [
        ["111-20261205-0000000001", "2026-12-05"],
        ["b-1", "2026-12-03"],
      ],
    ),
  "楽天市場の注文の一覧を読む",
);
o = await shop(
  "rakuten",
  `${ICHIBA}/?order_number=111`,
  `<h1>注文詳細</h1><a href="https://www.rakuten.co.jp/x/?l-id=ph_shopname_link_click_detail">米の店</a><div><a aria-label="米" href="#">お米 5kg</a>
  <div class="number-display--a size-s--b">3,000円</div><div><span>数量：</span><span>2</span></div></div>
  <div><span>小計</span><span>6,000円</span></div><div><span>クーポン利用</span><span>-500円</span></div>
  <div><span>支払い金額</span><span>5,500円</span></div>`,
);
expect(
  o.id === "111" &&
    o.total === 5500 &&
    o.store === "米の店" &&
    same(o.items, [{ name: "お米 5kg", price: 3000, quantity: 2 }]),
  "楽天市場の注文の詳細（クーポンを引いた支払い金額）を読む",
);
o = await shop(
  "rakuten",
  "https://books.rakuten.co.jp/mypage/delivery/status?order_number=b-1",
  `<div class="item-detail"><h2 class="item-detail__title"><a href="#">本の名前</a></h2><span class="item-detail__order-num">1</span><span class="item-detail__price-num">1,200円</span></div>
  <div class="receipt-table__row"><span>商品合計金額</span><span class="price">1,200円</span></div><div class="receipt-table__row"><span>総合計</span><span class="price">1,100円</span></div>`,
);
expect(
  o.total === 1100 && o.items[0].price === 1200 && o.store === "楽天ブックス",
  "楽天ブックスの詳細を読む",
);
o = await shop(
  "rakuten",
  "https://biccamera.rakuten.co.jp/mypage/detail/c-1",
  `注文番号：c-1<table><tr><th>お支払合計(税込)</th><td>6,280円</td></tr></table><div class="p-orderDelivery__productItem"><h4 class="p-orderDelivery__productTitle"><a href="#">掃除機</a></h4>
  <table><tr><th>単価(税込)</th><td>6,280円</td></tr><tr><th>数量</th><td>1</td></tr></table></div>`,
);
expect(o.id === "c-1" && o.total === 6280 && o.items[0].name === "掃除機", "楽天ビックの詳細を読む");
await shop(
  "rakuten",
  `${ICHIBA}/order-list`,
  `<div class="x1234567"><p>注文番号：123-456</p><p>山田 花子 様 090-1234-5678</p></div>`,
);
const outline = await page.evaluate(js("outline"));
expect(
  outline.includes("注文番号") && !/花子|山田|[1-9]/.test(outline.replace(/h1/g, "")),
  "読めなかったページの骨組みは、文字と数字を伏せる",
);

await browser.close();
