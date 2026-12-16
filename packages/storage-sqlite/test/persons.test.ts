import { describe, expect, it } from "vitest";
import { importFixture, newRepo } from "./helpers";

async function setup() {
  const { repo } = await newRepo();
  await importFixture(repo);
  const taro = await repo.createPerson("たろう");
  const hana = await repo.createPerson("はなちゃん");
  const both = await repo.createPerson("2人");
  return { repo, taro, hana, both };
}

describe("負担者とルール（US3）", () => {
  it("タグ・内訳・口座・お店のルールで振り分け、名義の違う Suica を見分ける", async () => {
    const { repo, taro, hana, both } = await setup();
    await repo.createPersonRule({ field: "tag", match: "exact", pattern: "はなちゃん", personId: hana });
    await repo.createPersonRule({ field: "tag", match: "exact", pattern: "たろう", personId: taro });
    await repo.createPersonRule({
      field: "store",
      match: "contains",
      pattern: "Suica（携帯決済）",
      personId: hana,
    });
    await repo.createPersonRule({
      field: "account",
      match: "exact",
      pattern: "モバイルSuica",
      personId: taro,
    });
    await repo.createPersonRule({ field: "subcategory", match: "contains", pattern: "2人", personId: both });

    const rows = await repo.listTransactions({ sort: "import-order" });
    const by = (pred: (r: (typeof rows)[number]) => boolean) => rows.filter(pred).map((r) => r.person);
    expect(by((r) => r.store === "Suica（携帯決済）")).toEqual(["はなちゃん"]);
    expect(by((r) => r.fromAccount === "モバイルSuica")).toEqual(["たろう", "たろう"]);
    expect(by((r) => r.memo.includes("#はなちゃん"))).toEqual(["はなちゃん"]);
    expect(by((r) => r.subcategory === "2人の食費")).toEqual(["2人", "2人", "2人"]);

    const oct = await repo.monthlySummary("2026-10");
    const byPerson = Object.fromEntries(oct.expenseByPerson.map((p) => [p.key, p.amount]));
    expect(byPerson.はなちゃん).toBe(980 + 3000);
    expect(byPerson.たろう).toBe(5500 + 480 + 230);
  });

  it("優先順位を入れ替えると結果が変わる", async () => {
    const { repo, hana, both } = await setup();
    const r1 = await repo.createPersonRule({
      field: "tag",
      match: "exact",
      pattern: "はなちゃん",
      personId: hana,
    });
    const r2 = await repo.createPersonRule({
      field: "category",
      match: "exact",
      pattern: "交際費",
      personId: both,
    });
    const cafe = async () => (await repo.listTransactions({ keyword: "カフェそら" }))[0]?.person;
    expect(await cafe()).toBe("はなちゃん");
    await repo.reorderPersonRules([r2, r1]);
    expect(await cafe()).toBe("2人");
  });

  it("手動設定はルールより優先され、解除するとルールに戻る", async () => {
    const { repo, hana, both } = await setup();
    await repo.createPersonRule({ field: "tag", match: "exact", pattern: "はなちゃん", personId: hana });
    const cafe = (await repo.listTransactions({ keyword: "カフェそら" }))[0];
    await repo.updateTransaction(cafe?.id as number, { personId: both });
    await repo.applyPersonRules();
    expect((await repo.listTransactions({ keyword: "カフェそら" }))[0]).toMatchObject({
      person: "2人",
      personManual: true,
    });
    await repo.updateTransaction(cafe?.id as number, { resetPersonToRules: true });
    expect((await repo.listTransactions({ keyword: "カフェそら" }))[0]).toMatchObject({
      person: "はなちゃん",
      personManual: false,
    });
  });

  it("負担者を削除するとルールと割り当てが外れる", async () => {
    const { repo, hana } = await setup();
    await repo.createPersonRule({ field: "tag", match: "exact", pattern: "はなちゃん", personId: hana });
    await repo.deletePerson(hana);
    expect(await repo.listPersonRules()).toEqual([]);
    expect(await repo.countTransactions({ personId: null })).toBe(25);
  });

  it("負担者名の重複と空文字は拒否する", async () => {
    const { repo } = await setup();
    await expect(repo.createPerson("たろう")).rejects.toThrow(/既に/);
    await expect(repo.createPerson("  ")).rejects.toThrow();
  });

  it("1 万件のルール再適用が 1 秒以内（SC-005）", async () => {
    const { repo, hana } = await setup();
    const { importFile } = await import("@oiko/core");
    const { ZaimCsvImporter } = await import("@oiko/adapter-zaim-csv");
    const header =
      "日付,方法,カテゴリ,カテゴリの内訳,支払元,入金先,品目,メモ,お店,通貨,収入,支出,振替,残高調整,通貨変換前の金額,集計の設定";
    const lines = Array.from(
      { length: 10000 },
      (_, i) =>
        `2026-09-${String((i % 28) + 1).padStart(2, "0")},payment,食費,外食,財布,-,,#はなちゃん,店${i},JPY,0,${i},0,0,${i},常に集計に含める`,
    );
    const t0 = performance.now();
    await importFile(
      [new ZaimCsvImporter()],
      repo,
      "big.csv",
      new TextEncoder().encode(`${header}\n${lines.join("\n")}\n`),
    );
    const importMs = performance.now() - t0;
    const t1 = performance.now();
    await repo.createPersonRule({ field: "tag", match: "exact", pattern: "はなちゃん", personId: hana });
    const ruleMs = performance.now() - t1;
    expect(await repo.countTransactions({ personId: hana })).toBe(10001);
    expect(importMs).toBeLessThan(10000);
    expect(ruleMs).toBeLessThan(1000);
  });
});
