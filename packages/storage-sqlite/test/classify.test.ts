import { type CategoryClassifier, classifyUnknown, storeKey } from "@oiko/core";
import { describe, expect, it } from "vitest";
import { newRepo } from "./helpers";

type Repo = Awaited<ReturnType<typeof newRepo>>["repo"];
let serial = 0;

async function add(repo: Repo, store: string, kind: "payment" | "income" = "payment") {
  serial++;
  await repo.importEntries({
    sourceKind: "test",
    sourceLabel: "テスト",
    fileName: "t.csv",
    errorCount: 0,
    entries: [
      {
        contentKey: `k${serial}`,
        occurrence: 1,
        payload: [],
        line: 1,
        kind,
        date: "2026-11-01",
        amount: 100,
        fromAccount: kind === "payment" ? "カード" : null,
        toAccount: kind === "income" ? "カード" : null,
        categoryKind: null,
        category: null,
        subcategory: null,
        item: "",
        memo: "",
        store,
        currency: "JPY",
        originalAmount: 100,
        includeInTotals: true,
      },
    ],
  });
  return Math.max(...(await repo.listTransactions({})).map((t) => t.id));
}

async function setup() {
  const { repo } = await newRepo();
  const food = await repo.createCategory({ kind: "expense", parentId: null, name: "食費" });
  const daily = await repo.createCategory({ kind: "expense", parentId: null, name: "日用品" });
  const salary = await repo.createCategory({ kind: "income", parentId: null, name: "給与" });
  const categoryOf = async (id: number) =>
    (await repo.listTransactions({})).find((t) => t.id === id)?.categoryId;
  return { repo, food, daily, salary, categoryOf };
}

/** お店の名前 → 答え。呼ばれた内容を記録する */
function fakeAi(answers: Record<string, number | null>) {
  const asked: string[] = [];
  const ai: CategoryClassifier = {
    async classify(stores) {
      asked.push(...stores.map((s) => s.store));
      return stores.map((s) => answers[s.store] ?? null);
    },
  };
  return { ai, asked };
}

describe("分類ルール（009 US1）", () => {
  it("全角・半角、大文字・小文字、空白の違いを同じお店とみなす", () => {
    expect(storeKey("ＡＭＡＺＯＮ．ＣＯ．ＪＰ")).toBe(storeKey("Amazon.co.jp"));
    expect(storeKey(" ｽｰﾊﾟｰ　みどり ")).toBe("スーパー みどり");
  });

  it("手で決めた分類を覚え、未分類の同じお店と以後の取引に使う", async () => {
    const { repo, food, categoryOf } = await setup();
    const a = await add(repo, "Cafe Sora");
    const b = await add(repo, "ＣＡＦＥ　ＳＯＲＡ");
    expect(await repo.assignCategory(a, food)).toBe(1);
    expect(await categoryOf(b)).toBe(food);
    const c = await add(repo, "cafe sora");
    expect(await repo.applyCategoryRules()).toBe(1);
    expect(await categoryOf(c)).toBe(food);
  });

  it("支出のルールは収入に使わない", async () => {
    const { repo, food, categoryOf } = await setup();
    await repo.assignCategory(await add(repo, "店"), food);
    const refund = await add(repo, "店", "income");
    await repo.applyCategoryRules();
    expect(await categoryOf(refund)).toBeNull();
  });

  it("AI の分類を直すとまとめて直り、手で分けた取引は変わらない", async () => {
    const { repo, food, daily, categoryOf } = await setup();
    const [a, b, c] = [await add(repo, "店"), await add(repo, "店"), await add(repo, "店")];
    await classifyUnknown(repo, fakeAi({ 店: food }).ai);
    expect(await repo.assignCategory(a, daily)).toBe(2);
    expect(await categoryOf(c)).toBe(daily);
    // 2 回目以降は利用者のルールなので、分類済みの取引は動かさない
    expect(await repo.assignCategory(b, food)).toBe(0);
    expect(await categoryOf(a)).toBe(daily);
  });

  it("AI は利用者のルールを上書きせず、未分類に戻すとルールが消える", async () => {
    const { repo, food, daily } = await setup();
    const a = await add(repo, "店");
    await repo.assignCategory(a, food);
    await repo.saveAiCategoryRules([{ storeKey: "店", store: "店", kind: "payment", categoryId: daily }]);
    expect(await repo.listCategoryRules()).toMatchObject([{ categoryId: food, origin: "user" }]);
    await repo.assignCategory(a, null);
    expect(await repo.listCategoryRules()).toEqual([]);
  });

  it("カテゴリの削除でルールが移動先に付け替わる", async () => {
    const { repo, food, daily } = await setup();
    await repo.assignCategory(await add(repo, "店"), food);
    await repo.deleteCategory(food, daily);
    expect((await repo.listCategoryRules())[0]?.categoryId).toBe(daily);
  });

  it("取引のないカテゴリは移動先なしで消せて、ルールも消える", async () => {
    const { repo, food } = await setup();
    await repo.saveAiCategoryRules([{ storeKey: "店", store: "店", kind: "payment", categoryId: food }]);
    await repo.deleteCategory(food);
    expect(await repo.listCategoryRules()).toEqual([]);
  });
});

describe("未知のお店の分類（009 US2）", () => {
  it("未知のお店だけを 1 回ずつ聞き、二度目は聞かない", async () => {
    const { repo, food, daily, categoryOf } = await setup();
    await repo.assignCategory(await add(repo, "既知"), food);
    const known = await add(repo, "既知");
    const x = await add(repo, "店X");
    await add(repo, "店X");
    await add(repo, "謎");
    const { ai, asked } = fakeAi({ 店X: daily });
    const r = await classifyUnknown(repo, ai);
    expect([...asked].sort()).toEqual(["店X", "謎"].sort());
    expect(r).toEqual({ categorized: 3, asked: 2, decided: 1, withheld: 0 });
    expect(await categoryOf(known)).toBe(food);
    expect(await categoryOf(x)).toBe(daily);
    await add(repo, "店X");
    const again = await classifyUnknown(repo, ai);
    expect(asked).toHaveLength(2);
    expect(again).toMatchObject({ categorized: 1, asked: 0 });
  });

  it("種類の違うカテゴリや存在しないカテゴリは判断できない扱い", async () => {
    const { repo, salary } = await setup();
    await add(repo, "A");
    await add(repo, "B");
    const r = await classifyUnknown(repo, fakeAi({ A: salary, B: 99999 }).ai);
    expect(r).toMatchObject({ asked: 2, decided: 0, categorized: 0 });
    expect((await repo.listCategoryRules()).every((x) => x.categoryId === null)).toBe(true);
  });

  it("振込と、振替の組に入った取引は送らない", async () => {
    const { repo } = await setup();
    await add(repo, "振込 サンプル タロウ");
    await add(repo, "カードサービス");
    await repo.createTransferRule({ storePattern: "カードサービス", accountId: null });
    const { ai, asked } = fakeAi({});
    expect((await classifyUnknown(repo, ai)).withheld).toBe(1);
    expect(asked).toEqual([]);
  });

  it("途中で失敗しても、答えのあった分は残る", async () => {
    const { repo, food } = await setup();
    for (let i = 0; i < 101; i++) await add(repo, `店${i}`);
    let calls = 0;
    const ai: CategoryClassifier = {
      async classify(stores) {
        if (++calls === 2) throw new Error("通信エラー");
        return stores.map(() => food);
      },
    };
    await expect(classifyUnknown(repo, ai)).rejects.toThrow("通信エラー");
    expect((await repo.listTransactions({})).filter((t) => t.categoryId === food)).toHaveLength(100);
  });

  it("AI がなくてもルールは使う", async () => {
    const { repo, food } = await setup();
    await repo.assignCategory(await add(repo, "店"), food);
    await add(repo, "店");
    expect(await classifyUnknown(repo, null)).toMatchObject({ categorized: 1, asked: 0 });
  });

  it("設定を保存して読める", async () => {
    const { repo } = await setup();
    expect(await repo.getSetting("x")).toBeNull();
    await repo.setSetting("x", "1");
    await repo.setSetting("x", "2");
    expect(await repo.getSetting("x")).toBe("2");
  });
});
