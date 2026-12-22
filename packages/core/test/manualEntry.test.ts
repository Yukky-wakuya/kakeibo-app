import { describe, expect, it } from "vitest";
import { addManualTransaction, manualEntry } from "../src/manualEntry";
import type { ManualEntryInput } from "../src/model";
import type { LedgerRepository } from "../src/ports";

const base: ManualEntryInput = {
  kind: "payment",
  date: "2026-12-20",
  amount: 1200,
  category: "食費",
  subcategory: "食料品",
  fromAccount: "財布",
  toAccount: null,
  store: "  スーパー  ",
  item: "",
  memo: "",
};

describe("manualEntry", () => {
  it("支出を正規化明細にする（手入力の ID を内容キーにする）", () => {
    const e = manualEntry(base, "abc");
    expect(e).toMatchObject({
      contentKey: "manual:abc",
      occurrence: 1,
      kind: "payment",
      date: "2026-12-20",
      amount: 1200,
      fromAccount: "財布",
      toAccount: null,
      categoryKind: "expense",
      category: "食費",
      subcategory: "食料品",
      store: "スーパー",
      currency: "JPY",
      originalAmount: 1200,
      includeInTotals: true,
    });
    expect(e.payload).toContain("2026-12-20");
  });

  it("収入は入金先、振替はカテゴリなし", () => {
    expect(
      manualEntry(
        {
          ...base,
          kind: "income",
          category: "給与",
          subcategory: null,
          fromAccount: null,
          toAccount: "銀行",
        },
        "x",
      ),
    ).toMatchObject({ categoryKind: "income", toAccount: "銀行", fromAccount: null });
    expect(
      manualEntry({ ...base, kind: "transfer", fromAccount: "銀行", toAccount: "財布" }, "y"),
    ).toMatchObject({ categoryKind: null, category: null, subcategory: null });
  });

  it("0 円・マイナスも受け付ける", () => {
    expect(manualEntry({ ...base, amount: 0 }, "z").amount).toBe(0);
    expect(manualEntry({ ...base, amount: -300 }, "z").amount).toBe(-300);
  });

  it("不正な入力は理由付きで拒む", () => {
    expect(() => manualEntry({ ...base, amount: 1.5 }, "e")).toThrow("金額");
    expect(() => manualEntry({ ...base, date: "2026-13-01" }, "e")).toThrow("日付");
    expect(() => manualEntry({ ...base, fromAccount: null }, "e")).toThrow("口座");
    expect(() =>
      manualEntry({ ...base, kind: "transfer", fromAccount: "銀行", toAccount: "銀行" }, "e"),
    ).toThrow("別の口座");
    expect(() => manualEntry({ ...base, category: null, subcategory: "食料品" }, "e")).toThrow("カテゴリ");
  });
});

describe("addManualTransaction", () => {
  it("取込元「手入力」として保存し、振替ルールを適用する", async () => {
    const calls: string[] = [];
    const repo = {
      importEntries: async (input: { sourceKind: string; sourceLabel: string; entries: unknown[] }) => {
        calls.push(`${input.sourceKind}/${input.sourceLabel}/${input.entries.length}`);
        return { batchId: 1, newCount: 1, existingCount: 0, errorCount: 0 };
      },
      applyTransferRules: async () => {
        calls.push("transfer");
        return 0;
      },
    } as unknown as LedgerRepository;
    await addManualTransaction(repo, base, "id1");
    expect(calls).toEqual(["manual/手入力/1", "transfer"]);
  });
});
