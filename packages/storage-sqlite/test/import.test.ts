import { ZaimCsvImporter } from "@oiko/adapter-zaim-csv";
import { describe, expect, it } from "vitest";
import { fixtureBytes, importFixture, newRepo } from "./helpers";

describe("取り込み（US1）", () => {
  it("全行を取り込み、口座とカテゴリを自動登録する", async () => {
    const { repo } = await newRepo();
    const r = await importFixture(repo);
    expect(r).toMatchObject({ newCount: 25, existingCount: 0, errorCount: 0 });
    expect(await repo.countTransactions({})).toBe(25);
    const accounts = (await repo.listAccounts()).map((a) => a.name);
    expect(accounts).toContain("モバイルSuica");
    expect(accounts).toContain("財布");
    const cats = await repo.listCategories();
    const food = cats.find((c) => c.name === "食費" && c.parentId === null);
    expect(food?.kind).toBe("expense");
    expect(cats.some((c) => c.name === "2人の食費" && c.parentId === food?.id)).toBe(true);
    // 収入の「その他」と支出の「その他」は別物
    expect(
      cats
        .filter((c) => c.name === "その他" && c.parentId === null)
        .map((c) => c.kind)
        .sort(),
    ).toEqual(["expense", "income"]);
  });

  it("同じファイルを再取り込みしても増えない", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const again = await importFixture(repo);
    expect(again).toMatchObject({ newCount: 0, existingCount: 25 });
    expect(await repo.countTransactions({})).toBe(25);
  });

  it("UTF-8 と Shift_JIS の同じ内容は同一とみなす", async () => {
    const { repo } = await newRepo();
    await importFixture(repo, "sample-utf8.csv");
    expect(await importFixture(repo, "sample-sjis.csv")).toMatchObject({ newCount: 0, existingCount: 25 });
  });

  it("同一内容の行が増えたファイルでは増えた分だけ新規になる", async () => {
    const { repo } = await newRepo();
    const text = new TextDecoder().decode(fixtureBytes("sample-utf8.csv"));
    const lines = text.trimEnd().split("\n");
    const header = lines[0] as string;
    const dupLine = lines[2] as string; // スーパーみどり 1200 円（元ファイルでは 2 行）
    const one = `${header}\n${dupLine}\n`;
    const three = `${header}\n${dupLine}\n${dupLine}\n${dupLine}\n`;
    const importer = new ZaimCsvImporter();
    const { importFile } = await import("@oiko/core");
    expect(await importFile([importer], repo, "a.csv", new TextEncoder().encode(one))).toMatchObject({
      newCount: 1,
    });
    expect(await importFile([importer], repo, "b.csv", new TextEncoder().encode(three))).toMatchObject({
      newCount: 2,
      existingCount: 1,
    });
    expect(await repo.countTransactions({})).toBe(3);
  });

  it("Zaim 形式でないファイルは取り込まない", async () => {
    const { repo } = await newRepo();
    const { importFile } = await import("@oiko/core");
    await expect(
      importFile([new ZaimCsvImporter()], repo, "x.csv", new TextEncoder().encode("a,b\n1,2\n")),
    ).rejects.toThrow(/認識できません/);
  });

  it("一覧を期間・キーワード・カテゴリで絞り込める", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    expect(await repo.countTransactions({ from: "2026-11-01", to: "2026-11-30" })).toBe(3);
    expect((await repo.listTransactions({ keyword: "ふるさと" })).map((t) => t.amount)).toEqual([14500]);
    const food = (await repo.listCategories()).find((c) => c.name === "食費" && c.parentId === null);
    const rows = await repo.listTransactions({ categoryId: food?.id as number });
    expect(rows.every((r) => r.category === "食費")).toBe(true);
    expect(rows).toHaveLength(4);
    // 既定は新しい日付順
    const all = await repo.listTransactions({});
    expect(all[0]?.date).toBe("2026-11-10");
  });
});
