import { readFileSync } from "node:fs";
import { ZaimCsvImporter } from "@oiko/adapter-zaim-csv";
import { importFile, type LedgerRepository } from "@oiko/core";
import { NodeSqliteDriver } from "../src/nodeDriver";
import { createLedgerRepository } from "../src/repository";

export const fixtureBytes = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/zaim/${name}`, import.meta.url)));

export async function newRepo() {
  const driver = new NodeSqliteDriver();
  const repo = createLedgerRepository(driver);
  await repo.migrate();
  return { repo, driver };
}

export const importers = [new ZaimCsvImporter()];

export async function importFixture(repo: LedgerRepository, name = "sample-utf8.csv") {
  return importFile(importers, repo, name, fixtureBytes(name));
}
