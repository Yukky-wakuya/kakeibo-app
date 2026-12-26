import { addManualTransaction, type ManualEntryInput } from "@oiko/core";
import { describe, expect, it } from "vitest";
import { newRepo } from "./helpers";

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
const add = (repo: Repo, input: ManualEntryInput) => addManualTransaction(repo, input, `a${++seq}`);

async function idOf(repo: Repo, name: string) {
  const a = (await repo.listAccounts()).find((x) => x.name === name);
  if (!a) throw new Error(`口座 ${name} がありません`);
  return a.id;
}

describe("口座の登録（008）", () => {
  it("取引がなくても口座を登録でき、残高の一覧に出る", async () => {
    const { repo } = await newRepo();
    const id = await repo.createAccount("財布");
    expect(await repo.listAccounts()).toEqual([{ id, name: "財布" }]);
    expect((await repo.listAccountBalances()).map((b) => b.name)).toEqual(["財布"]);
  });

  it("名前の前後の空白は除き、空の名前・同じ名前は登録できない", async () => {
    const { repo } = await newRepo();
    await repo.createAccount("  銀行A ");
    expect((await repo.listAccounts()).map((a) => a.name)).toEqual(["銀行A"]);
    await expect(repo.createAccount("銀行A")).rejects.toThrow("既にあります");
    await expect(repo.createAccount("  ")).rejects.toThrow("口座名");
  });

  it("登録した口座に手入力すると同じ口座が使われる", async () => {
    const { repo } = await newRepo();
    const id = await repo.createAccount("財布");
    await add(repo, pay("2026-12-01", 500, "財布"));
    expect(await repo.listAccounts()).toEqual([{ id, name: "財布" }]);
  });
});

describe("口座の削除（008）", () => {
  it("取引のない口座はそのまま削除でき、基準残高も消える", async () => {
    const { repo } = await newRepo();
    const id = await repo.createAccount("財布");
    await repo.setAccountBalance(id, "2026-12-01", 1000);
    expect(await repo.accountUsage(id)).toEqual({ transactions: 0, rules: 0 });
    await repo.deleteAccount(id);
    expect(await repo.listAccounts()).toEqual([]);
    expect(await repo.listAccountBalances()).toEqual([]);
  });

  it("取引がある口座は移動先が必要で、取引は移動先に移る", async () => {
    const { repo } = await newRepo();
    await add(repo, pay("2026-12-01", 500, "財布"));
    await add(repo, {
      ...pay("2026-12-02", 300, ""),
      kind: "transfer",
      fromAccount: "銀行A",
      toAccount: "財布",
    });
    const wallet = await idOf(repo, "財布");
    const bank = await idOf(repo, "銀行A");
    const cash = await repo.createAccount("現金");
    expect(await repo.accountUsage(wallet)).toEqual({ transactions: 2, rules: 0 });
    await expect(repo.deleteAccount(wallet)).rejects.toThrow("移動先");
    await expect(repo.deleteAccount(wallet, wallet)).rejects.toThrow("自身");

    await repo.deleteAccount(wallet, cash);
    expect((await repo.listAccounts()).map((a) => a.id).sort()).toEqual([bank, cash].sort());
    const rows = await repo.listTransactions({ sort: "import-order" });
    expect(rows.map((r) => [r.fromAccount, r.toAccount])).toEqual([
      ["現金", null],
      ["銀行A", "現金"],
    ]);
    expect((await repo.monthlySummary("2026-12")).expense).toBe(500);
  });

  it("照合ルール・振替ルールで使われている口座も、移動先へ付け替えて削除できる", async () => {
    const { repo } = await newRepo();
    const card = await repo.createAccount("カード");
    const shop = await repo.createAccount("通販");
    const bank = await repo.createAccount("銀行");
    const card2 = await repo.createAccount("新カード");
    await repo.createReconcileRule({
      name: "通販",
      detailAccountId: shop,
      chargeAccountId: card,
      chargeStorePattern: "通販",
      windowDays: 3,
      prefer: "detail",
    });
    await repo.createTransferRule({ storePattern: "カード", accountId: card });
    expect(await repo.accountUsage(card)).toEqual({ transactions: 0, rules: 2 });
    await expect(repo.deleteAccount(card)).rejects.toThrow("移動先");

    await repo.deleteAccount(card, card2);
    expect((await repo.listReconcileRules())[0]?.chargeAccountId).toBe(card2);
    expect((await repo.listTransferRules())[0]?.accountId).toBe(card2);
    expect((await repo.listAccounts()).some((a) => a.id === card)).toBe(false);
    expect(bank).toBeGreaterThan(0);
  });

  it("移動先に存在しない口座は選べない", async () => {
    const { repo } = await newRepo();
    await add(repo, pay("2026-12-01", 500, "財布"));
    await expect(repo.deleteAccount(await idOf(repo, "財布"), 9999)).rejects.toThrow("移動先");
  });
});
