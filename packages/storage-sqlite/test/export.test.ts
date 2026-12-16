import { ZaimCsvExporter } from "@oiko/adapter-zaim-csv";
import { describe, expect, it } from "vitest";
import { fixtureBytes, importFixture, newRepo } from "./helpers";

describe("書き出し（US5）", () => {
  it("取り込んだだけの帳簿は元の CSV と一致する", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const rows = await repo.listTransactions({ sort: "import-order" });
    const out = new TextDecoder().decode(new ZaimCsvExporter().export(rows));
    expect(out).toBe(new TextDecoder().decode(fixtureBytes("sample-utf8.csv")));
  });

  it("負担者を付けても書き出しは変わらず、カテゴリ変更は反映される", async () => {
    const { repo } = await newRepo();
    await importFixture(repo);
    const p = await repo.createPerson("たろう");
    await repo.createPersonRule({ field: "account", match: "contains", pattern: "カード", personId: p });
    const sub = await repo.createCategory({ kind: "expense", parentId: null, name: "サブスク" });
    const tx = (await repo.listTransactions({ keyword: "AI SERVICE" }))[0];
    await repo.updateTransaction(tx?.id as number, { categoryId: sub });
    const out = new TextDecoder().decode(
      new ZaimCsvExporter().export(await repo.listTransactions({ sort: "import-order" })),
    );
    const expected = new TextDecoder()
      .decode(fixtureBytes("sample-utf8.csv"))
      .replace(",通信,インターネット関連費,たろうのカード,", ",サブスク,-,たろうのカード,");
    expect(out).toBe(expected);
  });
});
