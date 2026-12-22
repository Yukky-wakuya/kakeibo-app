import { existsSync, readFileSync } from "node:fs";
import { importFile, suggestOverlaps } from "@oiko/core";
import { describe, expect, it } from "vitest";
import { importers, newRepo } from "./helpers";

const realUrl = new URL("../../../private/zaim-real.csv", import.meta.url);

/** 利用者の実データ（private/ にある場合のみ）。口座名はコードに書かず、データから選ぶ */
describe.skipIf(!existsSync(realUrl))("実データでの照合", () => {
  it("通販の明細と請求の重なりが候補として 1 秒以内に示される", async () => {
    const { repo } = await newRepo();
    await importFile(importers, repo, "real.csv", new Uint8Array(readFileSync(realUrl)));
    const accounts = await repo.listAccounts();
    const rows = await repo.listTransactions({});
    const card = accounts
      .filter((a) => a.name.includes("カード"))
      .map((a) => ({ a, n: rows.filter((r) => r.fromAccount === a.name).length }))
      .sort((x, y) => y.n - x.n)[0]?.a;
    if (!card) throw new Error("カードの口座がありません");
    const report: string[] = [];
    for (const [detail, pattern] of [
      ["Amazon.co.jp", "Amazon.co.jp"],
      ["楽天市場", "楽天市場"],
    ] as const) {
      const detailAccount = accounts.find((a) => a.name === detail);
      if (!detailAccount) continue;
      const id = await repo.createReconcileRule({
        name: detail,
        detailAccountId: detailAccount.id,
        chargeAccountId: card.id,
        chargeStorePattern: pattern,
        windowDays: 7,
        prefer: "detail",
      });
      const rule = (await repo.listReconcileRules()).find((r) => r.id === id);
      if (!rule) throw new Error("ルールがありません");
      const started = performance.now();
      const found = await suggestOverlaps(repo, rule);
      const elapsed = performance.now() - started;
      const charges = rows.filter((r) => r.fromAccount === card.name && r.store.includes(pattern));
      // 利用者が手で「集計に含めない」にしていた請求（＝重なりと判断していたもの）
      const manual = charges.filter((r) => !r.includeInTotals);
      const matchedManual = manual.filter((r) => found.some((s) => s.charge.id === r.id));
      report.push(
        `${detail}: 請求 ${charges.length} 件 / 手動で外した ${manual.length} 件 / 候補 ${found.length} 件（うち手動で外した請求 ${matchedManual.length} 件、要確認 ${found.filter((s) => s.ambiguous).length} 件）/ ${elapsed.toFixed(0)} ms`,
      );
      expect(elapsed).toBeLessThan(1000);
      for (const s of found) {
        expect(s.details.reduce((sum, d) => sum + d.amount, 0)).toBe(s.charge.amount);
      }
    }
    console.log(report.join("\n"));
  });
});
