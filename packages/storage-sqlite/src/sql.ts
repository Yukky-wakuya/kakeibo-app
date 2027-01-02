import { storeKey } from "@oiko/core";
import type { SqlDriver } from "./driver";

/** 複数行 INSERT 1 文あたりの行数（plugin-sql はプール接続のため、1 文単位で原子的に書く） */
const CHUNK = 200;

export const chunks = <T>(items: readonly T[], size = CHUNK): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

export const placeholders = (rows: number, cols: number) =>
  Array.from({ length: rows }, () => `(${Array(cols).fill("?").join(",")})`).join(",");

export const bool = (v: boolean) => (v ? 1 : 0);

/** SELECT COUNT(*) AS n の値 */
export async function count(db: SqlDriver, sql: string, params: Parameters<SqlDriver["select"]>[1] = []) {
  const [row] = await db.select<{ n: number }>(sql, params);
  return row?.n ?? 0;
}

/** 銀行の明細の表記の違い（半角カナ、カナの長音を「-」で書くもの）を吸収して比べるためのキー */
export const looseKey = (store: string) => storeKey(store).replace(/(?<=[ァ-ヴー])[-−‐]/g, "ー");
