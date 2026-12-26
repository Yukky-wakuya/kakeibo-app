import { existsSync, readFileSync } from "node:fs";

export const readFixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/zaim/${name}`, import.meta.url)));

/** 利用者の実データ（private/ に置いた場合のみ。リポジトリには含めない） */
export const realCsvUrl = new URL("../../../private/zaim-real.csv", import.meta.url);
export const hasRealCsv = existsSync(realCsvUrl);
