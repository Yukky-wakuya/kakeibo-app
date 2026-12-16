// 起動中の Oiko（tauri dev, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222）に
// CDP で接続し、取り込み〜集計〜負担者ルールまでを確認するスモークテスト。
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

// 負担者とルール
await page.click('[data-page="persons"]');
for (const name of ["たろう", "はなちゃん"]) {
  await page.fill('input[placeholder="新しい負担者の名前"]', name);
  await page.click('form.inline button[type="submit"]');
  await page.waitForSelector(`.list li:has-text("${name}")`);
}
await page.selectOption(".rule-form select >> nth=0", "store");
await page.fill(".rule-form input", "Suica（携帯決済）");
await page.selectOption(".rule-form select >> nth=1", "contains");
await page.selectOption(".rule-form select >> nth=2", { label: "はなちゃん" });
await page.click('.rule-form button[type="submit"]');
await page.waitForSelector("ol.rules li");
await page.selectOption(".rule-form select >> nth=0", "account");
await page.fill(".rule-form input", "モバイルSuica");
await page.selectOption(".rule-form select >> nth=1", "exact");
await page.selectOption(".rule-form select >> nth=2", { label: "たろう" });
await page.click('.rule-form button[type="submit"]');
await page.waitForFunction(() => document.querySelectorAll("ol.rules li").length === 2);
await shot("3-persons");

await page.click('[data-page="summary"]');
await page.selectOption('[data-testid="summary-month"]', "2026-10");
await page.waitForSelector('.card:has-text("負担者別") th:has-text("はなちゃん")');
const personCard = await page.textContent('.card:has-text("負担者別")');
expect(
  personCard?.includes("はなちゃん") && personCard.includes("¥3,000"),
  "名義の違う Suica がはなちゃんに ¥3,000",
);
expect(personCard?.includes("たろう") && personCard.includes("¥710"), "モバイルSuica がたろうに ¥710");
await shot("4-summary");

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
await page.selectOption("table.ledger tbody tr >> nth=0 >> select >> nth=0", { label: "サブスク" });
await page.click('[data-page="summary"]');
await page.selectOption('[data-testid="summary-month"]', "2026-11");
await page.waitForSelector('.card:has-text("カテゴリ別") th:has-text("サブスク")');
expect(
  (await page.textContent('.card:has-text("カテゴリ別")'))?.includes("¥3,610"),
  "付け替えた取引が 11 月の「サブスク」に ¥3,610",
);

// 照合（002）: 通販の明細とカードの請求を結びつける
await page.click('[data-page="import"]');
await page.setInputFiles('[data-testid="import-input"]', overlapFixture);
await page.waitForSelector('[data-testid="import-results"] li:has-text("overlap.csv")');
await page.click('[data-page="reconcile"]');
await page.click('[data-testid="rule-new"]');
const pattern = await page.inputValue('[data-testid="rule-pattern"]');
expect(pattern === "通販サイトA", `通販らしい口座からルールの入力が補われる（${pattern}）`);
await page.click('[data-testid="rule-save"]');
await page.click('[data-testid="search"]');
await page.waitForSelector('[data-testid="suggestion"]');
const suggestions = await page.locator('[data-testid="suggestion"]').count();
expect(suggestions === 6, `候補が 6 組（${suggestions}）`);
expect(
  (await page.textContent('[data-testid="confirm"]'))?.includes("5 組"),
  "要確認の 1 組を除いた 5 組が選ばれている",
);
await shot("6-reconcile");
await page.click('[data-testid="confirm"]');
await page.waitForSelector('.notice:has-text("5 組を結びつけました")');
await page.click('[data-testid="tab-links"]');
await page.waitForSelector('[data-testid="link-list"] .match');
expect((await page.locator('[data-testid="link-list"] .match').count()) === 5, "結びつけた組が 5 組");
await page.click('[data-page="transactions"]');
await page.fill('input[type="search"]', "通販サイトA");
await page.waitForSelector('[data-testid="link-badge"]');
const off = await page.locator('[data-testid="link-badge"]:text-is("照合で集計外")').count();
expect(off === 5, `請求 5 件が「照合で集計外」（${off}）`);
await shot("7-linked");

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

// 重複・振替（004）
await page.click('[data-page="pairs"]');
await page.click('[data-testid="transfer-search"]');
await page.waitForSelector('[data-testid="transfer-suggestion"]');
const transferText = await page.textContent('[data-testid="transfer-suggestion"] >> nth=0');
expect(transferText?.includes("¥5,000"), "Suica へのチャージ 5,000 円が振替の候補になる");
await page.click('[data-testid="transfer-confirm"]');
await page.waitForSelector('.notice:has-text("組を結びつけました")');
await page.fill('[data-testid="transfer-pattern"]', "カードサービス");
await page.click('[data-testid="transfer-rule-add"]');
await page.waitForSelector('[data-testid="transfer-rules"] li:has-text("カードサービス")');
const ruleText = await page.textContent('[data-testid="transfer-rules"] li');
expect(
  /該当 [2-9]/.test(ruleText ?? ""),
  `振替ルールが Zaim と銀行 CSV の引き落としに適用される（${ruleText?.trim()}）`,
);
await shot("9-pairs");
await page.click('[data-page="transactions"]');
await page.fill('input[type="search"]', "カードサービス");
await page.waitForSelector('[data-testid="link-badge"]:text-is("振替で集計外")');
expect(true, "一覧で「振替で集計外」と表示される");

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

await page.goto(`${base.origin}/`);
await browser.close();
console.log("スモークテスト成功");
