import type { LedgerRepository } from "@oiko/core";
import { SqliteLedgerRepository } from "@oiko/storage-sqlite";
import { createContext, useContext } from "react";
import { TauriSqlDriver } from "./platform/tauriSqlDriver";

/** アプリ全体で使うアダプターの組み立て（取込形式は importers.ts で利用者の定義から組み立てる） */
export interface Services {
  repo: LedgerRepository;
}

/** 通常は oiko.db。`?db=名前` を付けると別の DB を使う（自動テスト用に本番データを汚さないため） */
function databasePath(): string {
  const name = new URLSearchParams(window.location.search).get("db");
  return name && /^[a-z0-9-]+$/.test(name) ? `sqlite:oiko-${name}.db` : "sqlite:oiko.db";
}

/** 自動テスト用の DB で動いているか（AI や外部サイトには接続しない） */
export const isTestDatabase = () => databasePath() !== "sqlite:oiko.db";

let instance: Promise<Services> | null = null;

/** 1 度だけ組み立てる（React StrictMode で effect が 2 回走ってもマイグレーションを重ねて実行しない） */
export function createServices(): Promise<Services> {
  instance ??= (async () => {
    const repo = new SqliteLedgerRepository(await TauriSqlDriver.open(databasePath()));
    await repo.migrate();
    return { repo };
  })();
  return instance;
}

export const ServicesContext = createContext<Services | null>(null);

export function useServices(): Services {
  const s = useContext(ServicesContext);
  if (!s) throw new Error("Services が初期化されていません");
  return s;
}
