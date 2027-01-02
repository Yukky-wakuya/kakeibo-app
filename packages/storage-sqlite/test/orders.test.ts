import {
  classifyUnknown,
  type LedgerRepository,
  linkOrders,
  type NormalizedEntry,
  type OrderSource,
} from "@oiko/core";
import { describe, expect, it } from "vitest";
import { newRepo } from "./helpers";

const SOURCES: OrderSource[] = [{ sourceKind: "order:shop", chargeStore: /SHOP\.EXAMPLE/ }];
let line = 0;
const entry = (e: Partial<NormalizedEntry>): NormalizedEntry => ({
  contentKey: `k${++line}`,
  occurrence: 1,
  payload: [],
  line,
  kind: "payment",
  date: "2026-12-10",
  amount: 0,
  fromAccount: "カード",
  toAccount: null,
  categoryKind: "expense",
  category: null,
  subcategory: null,
  item: "",
  memo: "",
  store: "ｓｈｏｐ．ｅｘａｍｐｌｅ 利用",
  currency: "JPY",
  originalAmount: 0,
  includeInTotals: true,
  ...e,
});
const order = (id: string, amounts: number[], date = "2026-12-10") =>
  amounts.map((amount, i) =>
    entry({
      contentKey: `order:shop:${id}`,
      occurrence: i + 1,
      date,
      amount,
      fromAccount: "通販",
      store: "通販",
      item: `商品${id}-${i}`,
      memo: `注文番号 ${id}`,
      classifyByItem: true,
    }),
  );
async function add(repo: LedgerRepository, sourceKind: string, entries: NormalizedEntry[]) {
  const { batchId } = await repo.importEntries({
    sourceKind,
    sourceLabel: sourceKind,
    fileName: "x",
    entries,
    errorCount: 0,
  });
  return linkOrders(repo, SOURCES, batchId);
}
const expense = async (repo: LedgerRepository) => (await repo.monthlySummary("2026-12")).expense;

describe("通販の注文と請求の結びつけ（019）", () => {
  it("注文が先でも請求が先でも 1 度だけ数える。解除した組は作り直さない", async () => {
    const { repo } = await newRepo();
    expect(await add(repo, "order:shop", order("1", [1000, 500, -100]))).toBe(0);
    expect(
      await add(repo, "card", [entry({ amount: 1400, date: "2026-12-14" }), entry({ amount: 800 })]),
    ).toBe(1);
    expect(await add(repo, "order:shop", order("2", [800], "2026-12-09"))).toBe(1);
    expect(await expense(repo)).toBe(1400 + 800);
    const link = (await repo.listLinks())[0];
    expect(link).toMatchObject({ kind: "overlap", countedRole: "detail" });
    await repo.deleteLink(link?.id as number);
    expect(await add(repo, "card", [entry({ amount: 50 })])).toBe(0);
    expect(await repo.findImportedKeys("order:shop", ["order:shop:1", "order:shop:9"])).toEqual([
      "order:shop:1",
    ]);
  });

  it("お店が違う・日付が離れている・相手が 1 つに決まらないときは結びつけない", async () => {
    const { repo } = await newRepo();
    await add(repo, "order:shop", [...order("1", [1400]), ...order("2", [700]), ...order("3", [700])]);
    expect(
      await add(repo, "card", [
        entry({ amount: 1400, store: "スーパー" }),
        entry({ amount: 1400, date: "2026-12-05" }),
        entry({ amount: 700, date: "2026-12-12" }),
      ]),
    ).toBe(0);
  });

  it("分けて発送された注文は、商品の組み合わせで結びつける", async () => {
    const { repo } = await newRepo();
    await add(repo, "order:shop", order("1", [1000, 500, 300]));
    expect(
      await add(repo, "card", [entry({ amount: 1000 }), entry({ amount: 800, date: "2026-12-13" })]),
    ).toBe(2);
    expect(await expense(repo)).toBe(1800);
  });
});

describe("通販の商品の分類（019）", () => {
  it("お店ではなく品目ごとに分類し、許したときだけ商品名を AI に送る", async () => {
    const { repo } = await newRepo();
    await add(repo, "order:shop", [...order("1", [1000, 500]), ...order("2", [300])]);
    const id = await repo.createCategory({ kind: "expense", parentId: null, name: "食費" });
    const [first] = await repo.listTransactions({ sort: "import-order" });
    expect(await repo.assignCategory(first?.id as number, id)).toBe(0);
    expect(await repo.countTransactions({ categoryId: "none" })).toBe(2);

    const asked: string[] = [];
    const classifier = {
      classify: async (stores: readonly { store: string }[]) => {
        asked.push(...stores.map((s) => s.store));
        return stores.map(() => id);
      },
    };
    expect(await classifyUnknown(repo, classifier)).toMatchObject({ asked: 0, withheld: 2 });
    expect(await classifyUnknown(repo, classifier, { items: true })).toMatchObject({ asked: 2, decided: 2 });
    expect(asked).toEqual(["商品1-1", "商品2-0"]);
    expect(await repo.countTransactions({ categoryId: "none" })).toBe(0);
  });
});
