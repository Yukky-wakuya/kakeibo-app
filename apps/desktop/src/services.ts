import { ZaimCsvExporter, ZaimCsvImporter } from "@oiko/adapter-zaim-csv";
import type { Exporter, Importer, LedgerRepository } from "@oiko/core";
import { SqliteLedgerRepository } from "@oiko/storage-sqlite";
import { createContext, useContext } from "react";
import { TauriSqlDriver } from "./platform/tauriSqlDriver";

/** アプリ全体で使うアダプターの組み立て（ここだけが具体的な実装を知っている） */
export interface Services {
  repo: LedgerRepository;
  importers: Importer[];
  exporters: Exporter[];
}

/** 通常は oiko.db。`?db=名前` を付けると別の DB を使う（自動テスト用に本番データを汚さないため） */
function databasePath(): string {
  const name = new URLSearchParams(window.location.search).get("db");
  return name && /^[a-z0-9-]+$/.test(name) ? `sqlite:oiko-${name}.db` : "sqlite:oiko.db";
}

let instance: Promise<Services> | null = null;

/** 1 度だけ組み立てる（React StrictMode で effect が 2 回走ってもマイグレーションを重ねて実行しない） */
export function createServices(): Promise<Services> {
  instance ??= (async () => {
    const repo = new SqliteLedgerRepository(await TauriSqlDriver.open(databasePath()));
    await repo.migrate();
    return { repo, importers: [new ZaimCsvImporter()], exporters: [new ZaimCsvExporter()] };
  })();
  return instance;
}

export const ServicesContext = createContext<Services | null>(null);

export function useServices(): Services {
  const s = useContext(ServicesContext);
  if (!s) throw new Error("Services が初期化されていません");
  return s;
}
