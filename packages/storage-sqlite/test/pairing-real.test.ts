import { existsSync, readFileSync } from "node:fs";
import { importFile, suggestDuplicates, suggestTransfers } from "@oiko/core";
import { describe, expect, it } from "vitest";
import { importers, newRepo } from "./helpers";

const realUrl = new URL("../../../private/zaim-real.csv", import.meta.url);

/** 利用者の実データ（private/ にある場合のみ） */
describe.skipIf(!existsSync(realUrl))("実データでの重複・振替の探索", () => {
  it("1 秒以内に終わる", async () => {
    const { repo } = await newRepo();
    await importFile(importers, repo, "real.csv", new Uint8Array(readFileSync(realUrl)));
    const started = performance.now();
    const duplicates = await suggestDuplicates(repo);
    const transfers = await suggestTransfers(repo);
    const elapsed = performance.now() - started;
    console.log(
      `重複候補 ${duplicates.length} 組（Zaim だけなので 0 のはず）/ 振替候補 ${transfers.length} 組 / ${elapsed.toFixed(0)} ms`,
    );
    expect(duplicates).toEqual([]);
    expect(elapsed).toBeLessThan(1000);
  });
});
