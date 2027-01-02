// 起動中の Oiko（tauri dev, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222）に
// CDP で接続し、取り込みから週間レポートまで、全画面を通して確認するスモークテスト。
// 本番の oiko.db は使わず、?db=e2e-<時刻> で実行ごとに新しい DB ファイルを使う。
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const fixture = join(root, "fixtures", "zaim", "sample-sjis.csv");
const overlapFixture = join(root, "fixtures", "zaim", "overlap.csv");
const cardFixture = join(root, "fixtures", "mapped", "rakuten-card.csv");
const customBankFixture = join(root, "fixtures", "mapped", "custom-bank.csv");
const shotDir = process.env.OIKO_SHOT_DIR;
const appData = process.env.APPDATA;

async function connect() {
  for (let i = 0; i < 180; i++) {
    try {
      return await chromium.connectOverCDP("http://127.0.0.1:9222");
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error("WebView2 のデバッグポートに接続できませんでした");
}

function expect(cond, message) {
  if (!cond) throw new Error(`失敗: ${message}`);
  console.log(`✓ ${message}`);
}

const browser = await connect();
const page = browser.contexts()[0]?.pages()[0];
if (!page) throw new Error("ページが見つかりません");
const base = new URL(page.url());

// 実行ごとに新しい e2e 用 DB を使い、以前の e2e DB は消せるものだけ消す
const dbName = `e2e-${Date.now()}`;
if (appData) {
  const dir = join(appData, "com.oiko.app");
  for (const f of readdirSync(dir).filter((n) => n.startsWith("oiko-e2e-"))) {
    try {
      rmSync(join(dir, f), { force: true });
    } catch {
      // 使用中のファイルは次回に回す
    }
  }
}
await page.goto(`${base.origin}/?db=${dbName}`);
await page.waitForSelector(".sidebar", { timeout: 120000 });
expect(
  (await page.getAttribute('[data-page="dashboard"]', "class"))?.includes("active") &&
    (await page.isVisible('[data-testid="entry-form"]')),
  "起動するとダッシュボードが表示される",
);
const shot = async (name) =>
  shotDir && (await page.screenshot({ path: join(shotDir, `${name}.png`), fullPage: false }));

// 取り込み（Shift_JIS）
await page.click('[data-page="import"]');
await page.setInputFiles('[data-testid="import-input"]', fixture);
await page.waitForSelector('[data-testid="import-results"] li');
const result = await page.textContent('[data-testid="import-results"] li');
expect(result?.includes("新規 25 件"), `Shift_JIS の取り込みで 25 件が新規（${result?.trim()}）`);

// 再取り込みで増えない
await page.setInputFiles('[data-testid="import-input"]', fixture);
await page.waitForFunction(
  () => document.querySelectorAll('[data-testid="import-results"] > li').length === 2,
);
const again = await page.textContent('[data-testid="import-results"] li');
expect(again?.includes("新規 0 件") && again.includes("既存 25 件"), "再取り込みで新規 0 件");
await shot("1-import");

// 一覧
await page.click('[data-page="transactions"]');
await page.waitForSelector("table.ledger tbody tr");
const count = await page.textContent('[data-testid="tx-count"]');
expect(count?.trim() === "25 件", `一覧に 25 件（${count?.trim()}）`);
expect((await page.textContent("table.ledger")).includes("スーパーみどり"), "日本語が文字化けしていない");
await shot("2-transactions");

// 月次集計
await page.click('[data-page="summary"]');
await page.selectOption('[data-testid="summary-month"]', "2026-10");
await page.waitForFunction(
  () => document.querySelector('[data-testid="summary-expense"]')?.textContent === "¥110,071",
);
expect(true, "2026年10月の支出 ¥110,071");
expect(
  (await page.textContent('[data-testid="summary-income"]')) === "¥300,000",
  "2026年10月の収入 ¥300,000",
);

await shot("3-summary");

// カテゴリを作成し、取引に付け替えると集計に反映される
await page.click('[data-page="categories"]');
await page.fill('input[placeholder="大カテゴリを追加"] >> nth=0', "サブスク");
await page.click('form.add:has(input[placeholder="大カテゴリを追加"]) button >> nth=0');
await page.waitForSelector('.cat .grow:text-is("サブスク")');
expect(true, "大カテゴリ「サブスク」を作成");
await shot("5-categories");
await page.click('[data-page="transactions"]');
await page.fill('input[type="search"]', "AI SERVICE");
await page.waitForFunction(
  () => document.querySelector('[data-testid="tx-count"]')?.textContent?.trim() === "1 件",
);
await page.selectOption("table.ledger tbody tr >> nth=0 >> select >> nth=0", { label: "🔁 サブスク" });
await page.click('[data-page="summary"]');
await page.selectOption('[data-testid="summary-month"]', "2026-11");
await page.waitForSelector('.card:has-text("カテゴリ別") th:has-text("サブスク")');
expect(
  (await page.textContent('.card:has-text("カテゴリ別")'))?.includes("¥3,610"),
  "付け替えた取引が 11 月の「サブスク」に ¥3,610",
);

// 手で決めた分類が固定される（009）
await page.click('[data-page="ai"]');
await page.waitForSelector(
  '[data-testid="rule-list"] tr:has-text("AI SERVICE"):has-text("サブスク"):has-text("あなた")',
);
expect(true, "手で付け替えたお店が分類ルールとして固定される");
await shot("5b-ai");

// 照合（002・015）: 一覧で請求を 1 件選ぶと明細の候補が出て、そのまま結びつけられる
await page.click('[data-page="import"]');
await page.setInputFiles('[data-testid="import-input"]', overlapFixture);
await page.waitForSelector('[data-testid="import-results"] li:has-text("overlap.csv")');
expect(
  (await page.locator('[data-page="reconcile"], [data-page="pairs"]').count()) === 0,
  "照合と重複・振替のタブがない",
);
await page.click('[data-page="transactions"]');
await page.fill('input[type="search"]', "通販サイトA");
const charge481 = page.locator(
  'table.ledger tbody tr:has([aria-label^="2026-10-13 通販サイトA"]):has(td.amount:text-is("¥481"))',
);
await charge481.locator('[data-testid="tx-pick"]').check();
await page.waitForSelector('[data-testid="partner-overlap"]');
const partners = await page.textContent('[data-testid="partners"]');
expect(
  partners?.includes("¥544") && partners.includes("607"),
  "請求 481 円の候補に明細 544・544・-607 が出る",
);
await shot("6-partners");
await page
  .locator('.link-row:has-text("607"):has([data-testid="partner-overlap"])')
  .locator("button")
  .click();
await page.waitForSelector('.notice:has-text("照合として結びつけました")');
await page.click('[data-testid="link-badge"]:text-is("照合で集計外")');
await page.waitForSelector('[data-testid="link-group"] .link-row >> nth=3');
expect(true, "「照合で集計外」を押すと、組の 4 件が出る");
await shot("7-linked");
await page.click('[data-testid="link-delete"]');
await page.waitForSelector('.notice:has-text("解除しました")');
await page.waitForSelector('[data-testid="link-badge"]', { state: "detached" });
expect(true, "解除すると印が消える");
// 絞り込みを変えながら手で選んで結びつける
await charge481.locator('[data-testid="tx-pick"]').check();
await page.fill('input[type="search"]', "ドラッグストアC");
await page.waitForFunction(() => !document.querySelector("table.ledger")?.textContent?.includes("¥481"));
await page
  .locator('table.ledger tbody tr:has(.account:has-text("通販モールB")) [data-testid="tx-pick"]')
  .first()
  .check();
await page.waitForSelector('[data-testid="link-panel"] h2:text-is("2 件を選択中")');
await page.click('[data-testid="link-kind-overlap"]');
await page.waitForSelector('[data-testid="link-panel"] .badge.warn:has-text("差額")');
await shot("7b-manual-link");
await page.click('[data-testid="link-create"]');
await page.waitForSelector('.notice:has-text("2 件を照合にしました")');
expect(true, "検索を変えても選択が残り、金額の違う取引も差額を見て結びつけられる");
await page.fill('input[type="search"]', "");
await page.check('[data-testid="filter-linked"]');
await page.waitForFunction(
  () => document.querySelector('[data-testid="tx-count"]')?.textContent?.trim() === "2 件",
);
expect(true, "結びつけた取引だけに絞り込める");

// 取込形式（003）: 同梱の楽天カードで取り込み、カテゴリが補われる
await page.click('[data-page="import"]');
await page.setInputFiles('[data-testid="import-input"]', cardFixture);
await page.waitForSelector('[data-testid="import-results"] li:has-text("rakuten-card.csv")');
const card = await page.textContent('[data-testid="import-results"] li');
expect(
  card?.includes("楽天カード") && card.includes("新規 7 件") && card.includes("カテゴリを補った"),
  `楽天カードの CSV を判別して取り込み、カテゴリを補う（${card?.trim()}）`,
);

// 画面だけで新しい取込形式を作る
await page.click('[data-page="formats"]');
await page.click('[data-testid="format-new"]');
await page.setInputFiles('[data-testid="format-sample"]', customBankFixture);
await page.fill('[data-testid="format-name"]', "サンプル銀行");
await page.fill('[data-testid="format-account"]', "サンプル銀行 普通");
await page.click('[data-testid="amount-pair"]');
await page.fill('[data-testid="col-date"]', "日付");
await page.fill('[data-testid="col-store"]', "摘要");
await page.fill('[data-testid="col-outflow"]', "お支払金額");
await page.fill('[data-testid="col-inflow"]', "お預り金額");
await page.waitForSelector('[data-testid="format-preview"] .notice');
const previewText = await page.textContent('[data-testid="format-preview"] .notice');
expect(previewText?.includes("明細 3 件・エラー 0 件"), `プレビューで 3 件を解釈（${previewText}）`);
await shot("8-format");
await page.click('[data-testid="format-save"]');
await page.waitForSelector('[data-testid="format-list"] li:has-text("サンプル銀行")');
await page.click('[data-page="import"]');
await page.setInputFiles('[data-testid="import-input"]', customBankFixture);
await page.waitForSelector('[data-testid="import-results"] li:has-text("custom-bank.csv")');
const bank = await page.textContent('[data-testid="import-results"] li');
expect(bank?.includes("サンプル銀行: 新規 3 件"), `作った形式で取り込める（${bank?.trim()}）`);

// 未分類の取引だけに絞り込み、手でカテゴリを付ける（013）
const txCount = async () => Number.parseInt((await page.textContent('[data-testid="tx-count"]')) ?? "", 10);
await page.click('[data-page="transactions"]');
await page.waitForSelector("table.ledger tbody tr");
const allCount = await txCount();
await page.selectOption('[data-testid="filter-category"]', "none");
await page.waitForFunction(
  (n) => Number.parseInt(document.querySelector('[data-testid="tx-count"]')?.textContent ?? "", 10) < n,
  allCount,
);
const unclassified = await txCount();
expect(unclassified > 0, `未分類だけに絞り込める（${allCount} 件中 ${unclassified} 件）`);
await shot("8b-unclassified");
await page.locator("table.ledger tbody tr td select").first().selectOption({ index: 1 });
await page.waitForFunction(
  (n) => Number.parseInt(document.querySelector('[data-testid="tx-count"]')?.textContent ?? "", 10) < n,
  unclassified,
);
expect(true, "未分類の取引に手でカテゴリを付けられる");

// 振替（004・015）: 候補から結びつける。相手の記録がない引き落としはルールで振替にする
await page.click('[data-page="ai"]');
await page.click('[data-page="transactions"]');
await page.fill('input[type="search"]', "Suica");
await page.waitForSelector('table.ledger tbody tr:has-text("¥5,000")');
await page.locator('table.ledger tbody tr:has-text("¥5,000") [data-testid="tx-pick"]').first().check();
await page.click('[data-testid="partner-transfer"]');
await page.waitForSelector('.notice:has-text("振替として結びつけました")');
expect(true, "Suica へのチャージ 5,000 円を候補から振替にできる");
await page.click('[data-testid="transfer-rules"] summary');
await page.fill('[data-testid="transfer-pattern"]', "カードサービス");
await page.click('[data-testid="transfer-rule-add"]');
await page.waitForSelector('[data-testid="transfer-rules"] li:has-text("カードサービス")');
const ruleText = await page.textContent('[data-testid="transfer-rules"] li');
expect(
  /該当 [2-9]/.test(ruleText ?? ""),
  `振替ルールが Zaim と銀行 CSV の引き落としに適用される（${ruleText?.trim()}）`,
);
await shot("9-transfer-rules");
await page.fill('input[type="search"]', "カードサービス");
await page.waitForSelector('[data-testid="link-badge"]:text-is("振替で集計外")');
expect(true, "一覧で「振替で集計外」と表示される");

// 日付の修正（017）: 取り込み直しても重複せず、日付も戻らない
await page.fill('input[type="search"]', "電池 単3");
await page.waitForFunction(
  () => document.querySelector('[data-testid="tx-count"]')?.textContent?.trim() === "1 件",
);
await page.click('[data-testid="date-edit"]');
await page.fill('[data-testid="date-input"]', "2026-11-03");
await page.click('[data-testid="date-save"]');
await page.waitForSelector('[data-testid="date-edit"]:has-text("2026-11-03")');
await page.click('[data-page="import"]');
await page.setInputFiles('[data-testid="import-input"]', overlapFixture);
await page.waitForSelector('[data-testid="import-results"] li:has-text("overlap.csv"):has-text("新規 0 件")');
await page.click('[data-page="transactions"]');
await page.fill('input[type="search"]', "電池 単3");
await page.waitForFunction(
  () => document.querySelector('[data-testid="tx-count"]')?.textContent?.trim() === "1 件",
);
expect(
  (await page.textContent('[data-testid="date-edit"]'))?.includes("2026-11-03 修正済み"),
  "直した日付は、取り込み直しても戻らず重複しない",
);
await page.click('[data-testid="date-edit"]');
await shot("9b-date");
await page.click('[data-testid="date-reset"]');
await page.waitForSelector('.notice:has-text("元の日付（2026-11-05）に戻しました")');

// お店・品目の修正（018）
await page.click('[data-testid="store-edit"]');
await page.fill('[data-testid="item-input"]', "電池 単3 4本");
await page.click('[data-testid="store-save"]');
await page.waitForSelector('[data-testid="store-edit"]:has-text("電池 単3 4本"):has-text("修正済み")');
await page.click('[data-testid="store-edit"]');
await shot("9d-store");
await page.click('[data-testid="store-reset"]');
await page.waitForSelector('[data-testid="store-edit"]:has-text("修正済み")', { state: "detached" });
expect(true, "品目を直せて、取り込んだときの内容に戻せる");
const options = page.locator("table.ledger tbody tr select").first();
expect(
  (await options.locator("optgroup").first().getAttribute("label")) === "よく使う" &&
    (await options.locator("option").nth(1).textContent())?.match(/^\p{Extended_Pictographic}/u),
  "カテゴリの選択肢は「よく使う」が先頭で、絵文字が付く",
);

// 除外ルール（017）
await page.click('[data-testid="exclusion-rules"] summary');
await page.selectOption('[data-testid="exclusion-kind"]', "payment");
await page.fill('[data-testid="exclusion-store"]', "通販サイトA");
await page.click('[data-testid="exclusion-add"]');
await page.waitForSelector('[data-testid="excluded-badge"]');
expect(true, "除外ルールに当てはまる取引に「ルールで集計外」と出る");
await shot("9c-exclusion");
await page.click('[data-testid="exclusion-rules"] li button');
await page.waitForSelector('[data-testid="excluded-badge"]', { state: "detached" });
expect(true, "ルールを消すと集計に戻る");

// グラフ（006）
await page.click('[data-page="charts"]');
await page.waitForSelector('[data-testid="chart-trend"] svg path');
await page.locator('[data-testid="chart-trend"] .hit').first().hover();
await page.waitForSelector(".tooltip");
const tip = await page.textContent(".tooltip");
expect(
  tip?.includes("2026年10月") && tip.includes("収入") && tip.includes("支出"),
  `ツールチップに月の収入・支出（${tip}）`,
);
await page.click('[data-testid="chart-trend"] button:has-text("表で見る")');
const tableText = await page.textContent('[data-testid="chart-trend"] table');
expect(tableText?.includes("2026年11月"), "表で見ると月ごとの値が表示される");
await shot("10-charts");

// カテゴリの色とアイコン（007）
await page.click('[data-page="categories"]');
await page.click('.cat-group:has(> .cat .grow:text-is("食費")) > .cat [data-testid="style-button"]');
await page.click('[data-testid="style-editor"] .emoji-grid button:text-is("🍞")');
await page.fill('[data-testid="style-color"]', "#ec4647");
await page.click('[data-testid="style-save"]');
await page.waitForSelector('.cat-group:has(> .cat .grow:text-is("食費")) > .cat .swatch:has-text("🍞")');
expect(true, "「食費」に色とアイコン 🍞 を設定");
await shot("11-category-style");

// ダッシュボード（007）: 月の値が月次集計と同じで、円グラフにカテゴリのアイコンが出る
// グラフの 10 月の支出（月次集計と同じ値）と比べる
const summaryExpense = /(¥[\d,]+)支出/.exec(tip ?? "")?.[1];
await page.click('[data-page="dashboard"]');
await page.selectOption('[data-testid="dashboard-month"]', "2026-10");
await page.waitForFunction(
  (v) => document.querySelector('[data-testid="dashboard-expense"]')?.textContent === v,
  summaryExpense,
);
expect(true, `ダッシュボードの 10 月の支出がグラフ・月次集計と同じ（${summaryExpense}）`);
await page.waitForSelector('[data-testid="pie-chart"] svg path.slice');
const legend = await page.textContent(".pie-legend");
expect(legend?.includes("🍞") && legend.includes("食費"), "円グラフの凡例にカテゴリのアイコンが出る");
await page.locator('[data-testid="pie-chart"] path.slice').first().focus();
const center = await page.textContent(".pie-center");
expect(/¥[\d,]+/.test(center ?? "") && center?.includes("%"), `扇にフォーカスで金額と割合（${center}）`);
await shot("12-dashboard");

// 手入力（007）
const now = new Date();
const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
await page.selectOption('[data-testid="dashboard-month"]', thisMonth);
await page.waitForSelector(`.totals[data-month="${thisMonth}"]`);
const before = await page.textContent('[data-testid="dashboard-expense"]');
const yenNum = (t) => Number((t ?? "").replace(/[^\d-]/g, ""));
await page.fill('[data-testid="entry-amount"]', "1,234");
await page.selectOption("#entry-category", { index: 1 });
await page.fill('[data-testid="entry-from"]', "e2e財布");
await page.fill('[data-testid="entry-store"]', "e2eテスト店");
await page.click('[data-testid="entry-submit"]');
await page.waitForSelector('[data-testid="entry-message"]:has-text("追加しました")');
await page.waitForFunction(
  (v) => document.querySelector('[data-testid="dashboard-expense"]')?.textContent !== v,
  before,
);
const after = await page.textContent('[data-testid="dashboard-expense"]');
expect(
  yenNum(after) - yenNum(before) === 1234,
  `手入力の 1,234 円が今月の支出に入る（${before} → ${after}）`,
);
await page.fill('[data-testid="entry-amount"]', "12.5");
await page.click('[data-testid="entry-submit"]');
await page.waitForSelector('[data-testid="entry-message"]:has-text("整数")');
expect(true, "整数でない金額は追加しない");

// 口座の残高と総資産（007）
await page.click('[data-page="accounts"]');
const row = page.locator('[data-testid="account-row"]:has-text("e2e財布")');
await row.locator('button:has-text("残高を登録")').click();
await row.locator('input[type="date"]').fill("2026-01-01");
await row.locator('[data-testid="account-amount"]').fill("10000");
await row.locator('button[type="submit"]').click();
await page.waitForSelector(
  '[data-testid="account-row"]:has-text("e2e財布") [data-testid="account-balance"]:text-is("¥8,766")',
);
expect(true, "基準 10,000 円から手入力の 1,234 円を引いた ¥8,766");
await shot("13-accounts");
await page.click('[data-page="dashboard"]');
await page.waitForSelector('[data-testid="dashboard-assets"]:text-is("¥8,766")');
expect(true, "ダッシュボードの総資産に ¥8,766");
await shot("14-dashboard-assets");

// 口座の追加と削除（008）
await page.click('[data-page="accounts"]');
for (const name of ["e2e新口座", "e2e空口座"]) {
  await page.fill('[data-testid="account-new-name"]', name);
  await page.click('[data-testid="account-add"]');
  await page.waitForSelector(`[data-testid="account-row"]:has-text("${name}")`);
}
expect(true, "口座を追加すると一覧に出る");
const empty = page.locator('[data-testid="account-row"]:has-text("e2e空口座")');
await empty.locator('[data-testid="account-delete"]').click();
await page.click('[data-testid="account-delete-confirm"]');
await page.waitForSelector('[data-testid="account-row"]:has-text("e2e空口座")', { state: "detached" });
expect(true, "取引のない口座はそのまま削除できる");
await row.locator('[data-testid="account-delete"]').click();
const box = await page.textContent('[data-testid="account-delete-box"]');
expect(box?.includes("取引 1 件"), `使っている取引の件数が出る（${box?.trim()}）`);
await page.selectOption('[data-testid="account-move-to"]', { label: "e2e新口座" });
await page.click('[data-testid="account-delete-confirm"]');
await page.waitForSelector('[data-testid="account-row"]:has-text("e2e財布")', { state: "detached" });
await page.click('[data-page="transactions"]');
await page.fill('input[type="search"]', "e2eテスト店");
await page.waitForSelector('tr:has-text("e2eテスト店"):has-text("e2e新口座")');
expect(true, "削除した口座の取引は移動先の口座に移る");
await shot("15-accounts-delete");

// 自動取得（010）: 画面だけ確かめる（外部のサイトには接続しない）
await page.click('[data-page="sync"]');
await page.waitForSelector('[data-testid="sync-rakuten-bank"]');
expect(
  (await page.locator('[data-testid="sync-rakuten-card"] button:has-text("画面を開いて取得")').count()) === 1,
  "自動取得の画面に楽天銀行・楽天カードが出る",
);
for (const id of ["amazon", "rakuten-ichiba"])
  expect(
    (await page.locator(`[data-testid="sync-${id}"] input[type=checkbox]`).isChecked()) === false,
    `${id} の購入履歴は、選ばない限り自動で取得しない（019）`,
  );
await page.click('[data-testid="passphrase"] summary');
expect(
  (await page.getAttribute('[aria-label="合言葉 1"]', "type")) === "text",
  "合言葉の登録欄が、日本語入力を使える種類になっている",
);
await shot("16-sync");

// 月の予算（011）: 今月の支出より小さい予算を決めると、ダッシュボードに超過が出る
await page.click('[data-page="dashboard"]');
await page.waitForSelector(`.totals[data-month="${thisMonth}"]`);
await page.waitForSelector(".pie-legend li");
const topName = (await page.textContent(".pie-legend li")) ?? "";
await page.click('[data-page="categories"]');
await page.waitForSelector(".cat-group");
const names = await page.locator(".cat-group > .cat > .grow").allTextContents();
const spentName = names.find((n) => topName.includes(n));
const budgetCell = page.locator(
  `.cat-group:has(> .cat .grow:text-is("${spentName}")) > .cat [data-testid="budget-input"]`,
);
await budgetCell.fill("1,000");
await budgetCell.press("Enter");
await page.waitForSelector('[data-testid="budget-total"]:text-is("予算：1,000円")');
expect(true, "支出のカテゴリの見出しが「予算：1,000円」になる");
await page.waitForSelector('[data-testid="income-total"]:text-is("収入：0円")');
expect(true, "収入のカテゴリの見出しに今月の収入が出る");
await shot("17-budget");
await page.click('[data-page="dashboard"]');
await page.waitForSelector('[data-testid="budget-list"] li:has-text("超過")');
const budgetText = await page.textContent('[data-testid="budget-list"] li');
expect(
  budgetText?.includes("¥234 超過") && budgetText.includes("¥1,234 / ¥1,000"),
  `予算 1,000 円に対する超過が出る（${budgetText}）`,
);
await page.click('[data-testid="budget-list"] .budget-item');
await page.waitForSelector('[data-testid="budget-details"]');
await shot("18-dashboard-budget");
await page.click('[data-testid="budget-edit-transactions"]');
await page.waitForSelector('table.ledger tr:has-text("e2eテスト店")');
expect(
  (await page.inputValue('[data-testid="filter-month"]')) === thisMonth &&
    (await page.textContent('[data-testid="tx-count"]'))?.trim() === "1 件",
  "予算のカテゴリを押すと内訳が開き、その月・カテゴリの取引一覧へ移れる",
);
await page.click('[data-page="summary"]');
await page.selectOption('[data-testid="summary-month"]', "2026-10");
await page.locator('[data-testid="summary-edit"]').first().click();
await page.waitForSelector("table.ledger tbody tr");
expect(
  (await page.inputValue('[data-testid="filter-month"]')) === "2026-10",
  "月次集計の「修正」から取引一覧へ移れる",
);

// ダッシュボードの配置（018）
await page.click('[data-page="dashboard"]');
const panel = (id) => page.locator(`[data-panel="${id}"]`);
await panel("budget").waitFor();
const dragBy = async (locator, dx, dy) => {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 10 });
  await page.mouse.up();
};
const pieBox = await panel("pie").boundingBox();
await dragBy(panel("budget").locator(".panel-grip"), -pieBox.width, 0);
const [b1, p1] = [await panel("budget").boundingBox(), await panel("pie").boundingBox()];
expect(b1.x < pieBox.x + 5 && p1.y > b1.y, "パネルをドラッグすると動き、重なるパネルがよける");
await page.selectOption('[data-testid="dashboard-month"]', "2026-10");
await page.waitForSelector(".pie-legend");
await dragBy(panel("pie").locator(".panel-resize"), -350, 0);
await page.waitForSelector(".pie-legend", { state: "detached" });
await shot("18b-dashboard-small");
expect(true, "小さくすると円だけになる");
await panel("pie").locator(".panel-resize").focus();
for (let i = 0; i < 9; i++) await page.keyboard.press("ArrowRight");
for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowDown");
await page.waitForSelector('[data-testid="pie-details"]');
await shot("18c-dashboard-large");
expect(true, "大きくすると金額の大きい内訳も出る（矢印キーでも変えられる）");
const placed = await panel("budget").getAttribute("style");
await page.reload();
await panel("budget").waitFor();
expect((await panel("budget").getAttribute("style")) === placed, "配置は開き直しても残る");
await page.click('[data-testid="layout-reset"]');
await page.waitForFunction(
  (old) => document.querySelector('[data-panel="budget"]')?.getAttribute("style") !== old,
  placed,
);
expect(true, "配置を最初に戻せる");

// 左の一覧の並べ替え（011）
const navOrder = () => page.locator("[data-page]").evaluateAll((els) => els.map((e) => e.dataset.page));
expect(
  (await navOrder()).slice(0, 6).join() === "dashboard,transactions,summary,categories,charts,accounts",
  "左の一覧の初期の並び",
);
const chartsBox = await page.locator('[data-page="charts"]').boundingBox();
const txBox = await page.locator('[data-page="transactions"]').boundingBox();
await page.mouse.move(chartsBox.x + 30, chartsBox.y + chartsBox.height / 2);
await page.mouse.down();
await page.mouse.move(txBox.x + 30, txBox.y + txBox.height / 2 - 6, { steps: 8 });
await shot("19-nav-drag");
await page.mouse.up();
expect((await navOrder()).slice(0, 3).join() === "dashboard,charts,transactions", "ドラッグで並べ替えられる");
expect(
  (await page.getAttribute('[data-page="dashboard"]', "class"))?.includes("active"),
  "ドラッグしただけでは画面が切り替わらない",
);
await page.locator('[data-page="charts"]').press("Alt+ArrowDown");
await page.reload();
await page.waitForSelector(".sidebar");
expect(
  (await navOrder()).slice(0, 3).join() === "dashboard,transactions,charts",
  "キーボードでも動かせて、並びは開き直しても残る",
);

// 週間レポート（012）: 画面と本文だけ確かめる（テスト用の DB では AI にも Slack にも接続しない）
await page.click('[data-page="report"]');
await page.fill("#slack-url", "https://example.com/services/T0/B0/x");
await page.press("#slack-url", "Enter");
await page.waitForSelector('[data-testid="report-message"]:has-text("hooks.slack.com")');
expect(true, "Slack の Webhook 以外の URL は登録できない");
const owners = page.locator('[data-testid="report-owners"]');
await owners.locator("summary").click();
await owners.getByLabel("日用雑貨の割り振り").selectOption("二人共通");
await owners.locator('tr:has-text("日用雑貨") select').evaluate((e) => e.value === "二人共通");
await page.waitForTimeout(500);
await page.click('[data-testid="report-this-week"]');
await page.waitForSelector('[data-testid="report-draft"]');
const draftText = await page.textContent('[data-testid="report-draft"]');
expect(
  draftText?.includes("二人共通 ¥1,234") &&
    draftText.includes("¥234 超過") &&
    !draftText.includes("e2eテスト店"),
  "今週のレポートに割り振りと予算オーバーが出て、お店は出ない（020）",
);
await shot("20-report");

await page.goto(`${base.origin}/`);
await browser.close();
console.log("スモークテスト成功");
