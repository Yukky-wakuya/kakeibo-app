import { ZaimCsvExporter } from "@oiko/adapter-zaim-csv";
import { addManualTransaction, type ManualEntryInput, manualEntry } from "@oiko/core";
import { describe, expect, it } from "vitest";
import { importFixture, newRepo } from "./helpers";

type Repo = Awaited<ReturnType<typeof newRepo>>["repo"];

const pay = (date: string, amount: number, from: string): ManualEntryInput => ({
  kind: "payment",
  date,
  amount,
  category: "食費",
  subcategory: null,
  fromAccount: from,
  toAccount: null,
  store: "",
  item: "",
  memo: "",
});

let seq = 0;
const add = (repo: Repo, input: ManualEntryInput) => addManualTransaction(repo, input, `t${++seq}`);

async function accountId(repo: Repo, name: string) {
  const a = (await repo.listAccounts()).find((x) => x.name === name);
  if (!a) throw new Error(`口座 ${name} がありません`);
  return a.id;
}

async function balanceOf(repo: Repo, name: string) {
  return (await repo.listAccountBalances()).find((b) => b.name === name)?.balance;
}

describe("手入力（007 US2）", () => {
  it("取込元「手入力」として一覧と集計に入り、口座とカテゴリが登録される", async () => {
    const { repo } = await newRepo();
    await add(repo, { ...pay("2026-12-20", 1200, "財布"), subcategory: "外食", store: "定食屋" });
    const [row] = await repo.listTransactions({});
    expect(row).toMatchObject({
      kind: "payment",
      amount: 1200,
      fromAccount: "財布",
      category: "食費",
      subcategory: "外食",
      store: "定食屋",
      sourceKind: "manual",
      sourceLabel: "手入力",
    });
    expect((await repo.monthlySummary("2026-12")).expense).toBe(1200);
  });

  it("同じ内容を 2 回入れても別の取引になる", async () => {
    const { repo } = await newRepo();
    await add(repo, pay("2026-12-20", 500, "財布"));
    await add(repo, pay("2026-12-20", 500, "財布"));
    expect(await repo.countTransactions({})).toBe(2);
  });

  it("Zaim 形式で書き出せる", async () => {
    const { repo } = await newRepo();
    await add(repo, { ...pay("2026-12-20", 1200, "財布"), store: "定食屋", memo: "昼" });
    const out = new TextDecoder().decode(new ZaimCsvExporter().export(await repo.listTransactions({})));
    expect(out.split(/\r?\n/)[1]).toBe(
      "2026-12-20,payment,食費,-,財布,-,,昼,定食屋,JPY,0,1200,0,0,1200,常に集計に含める",
    );
  });
});

describe("口座の残高（007 US3）", () => {
  it("基準日より後の取引で増減する（基準日当日以前は数えない）", async () => {
    const { repo } = await newRepo();
    await add(repo, pay("2026-10-01", 999, "銀行A"));
    await add(repo, pay("2026-10-02", 3000, "銀行A"));
    await add(repo, {
      ...pay("2026-10-03", 20000, ""),
      kind: "income",
      category: "給与",
      fromAccount: null,
      toAccount: "銀行A",
    });
    await add(repo, {
      ...pay("2026-10-04", 5000, "銀行A"),
      kind: "transfer",
      category: null,
      toAccount: "財布",
    });
    const a = await accountId(repo, "銀行A");
    await repo.setAccountBalance(a, "2026-10-01", 100000);
    expect(await balanceOf(repo, "銀行A")).toBe(112000);
    expect(await balanceOf(repo, "財布")).toBeNull();

    await repo.setAccountBalance(await accountId(repo, "財布"), "2026-09-30", 0);
    expect(await balanceOf(repo, "財布")).toBe(5000);
    expect((await repo.listAccountBalances()).find((b) => b.name === "銀行A")).toMatchObject({
      asOf: "2026-10-01",
      baseAmount: 100000,
    });

    await repo.clearAccountBalance(a);
    expect(await balanceOf(repo, "銀行A")).toBeNull();
  });

  it("重複の組で集計に使わない側は数えないが、集計外の取引は数える", async () => {
    const { repo } = await newRepo();
    await add(repo, pay("2026-10-05", 1000, "銀行A"));
    await add(repo, pay("2026-10-05", 1000, "銀行A"));
    await add(repo, pay("2026-10-06", 300, "銀行A"));
    const [r3, r2, r1] = await repo.listTransactions({});
    await repo.createLink({
      kind: "duplicate",
      countedRole: "first",
      members: [
        { transactionId: r1?.id as number, role: "first" },
        { transactionId: r2?.id as number, role: "second" },
      ],
    });
    await repo.updateTransaction(r3?.id as number, { includeInTotals: false });
    await repo.setAccountBalance(await accountId(repo, "銀行A"), "2026-10-01", 10000);
    expect(await balanceOf(repo, "銀行A")).toBe(10000 - 1000 - 300);
  });

  it("残高調整は入金先を増やし支払元を減らす", async () => {
    const { repo } = await newRepo();
    const plus = { ...manualEntry(pay("2026-10-08", 400, "x"), "b1"), kind: "balance" as const };
    await repo.importEntries({
      sourceKind: "test",
      sourceLabel: "テスト",
      fileName: "t",
      entries: [
        { ...plus, fromAccount: null, toAccount: "カード", categoryKind: null, category: null },
        {
          ...plus,
          contentKey: "b2",
          fromAccount: "カード",
          toAccount: null,
          categoryKind: null,
          category: null,
          amount: 100,
        },
      ],
      errorCount: 0,
    });
    await repo.setAccountBalance(await accountId(repo, "カード"), "2026-10-01", -5000);
    expect(await balanceOf(repo, "カード")).toBe(-5000 + 400 - 100);
  });

  it("基準の入力を検証する", async () => {
    const { repo } = await newRepo();
    await add(repo, pay("2026-10-05", 1000, "銀行A"));
    const a = await accountId(repo, "銀行A");
    await expect(repo.setAccountBalance(a, "2026/10/01", 0)).rejects.toThrow("日付");
    await expect(repo.setAccountBalance(a, "2026-10-01", 1.5)).rejects.toThrow("整数");
  });
});

describe("カテゴリの色とアイコン（007 US4）", () => {
  it("大カテゴリに設定・解除できる", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const food = (await repo.listCategories()).find((c) => c.name === "食費" && c.parentId === null);
    expect(food).toMatchObject({ color: null, icon: null });
    await repo.updateCategory(food?.id as number, { color: "#EC4647", icon: "🍚" });
    expect((await repo.listCategories()).find((c) => c.id === food?.id)).toMatchObject({
      color: "#ec4647",
      icon: "🍚",
    });
    await repo.updateCategory(food?.id as number, { color: null, icon: null });
    expect((await repo.listCategories()).find((c) => c.id === food?.id)).toMatchObject({
      color: null,
      icon: null,
    });
  });

  it("不正な色・長すぎるアイコン・内訳への設定は拒む", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const cats = await repo.listCategories();
    const top = cats.find((c) => c.parentId === null) ?? cats[0];
    const sub = cats.find((c) => c.parentId !== null);
    await expect(repo.updateCategory(top?.id as number, { color: "red" })).rejects.toThrow("色");
    await expect(
      repo.updateCategory(top?.id as number, { icon: "とても長いアイコンの文字" }),
    ).rejects.toThrow("アイコン");
    await expect(repo.updateCategory(sub?.id as number, { color: "#000000" })).rejects.toThrow("大カテゴリ");
  });
});
