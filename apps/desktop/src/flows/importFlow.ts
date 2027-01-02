import { ClaudeClassifier } from "@oiko/adapter-claude";
import { type Order, orderEntries, SHOPS, type Shop } from "@oiko/adapter-shop-web";
import {
  type ClassifyResult,
  classifyUnknown,
  finishImport,
  type ImportSummary,
  importFile,
  type LedgerRepository,
  linkOrders,
} from "@oiko/core";
import { errorMessage } from "../format";
import { aiClient, aiSettings } from "./ai";
import { loadImporters } from "./importers";

/** ルール・過去の取引で分類し、残ったお店だけを AI に聞く。AI の用意がなければ AI は使わない */
export async function classify(repo: LedgerRepository): Promise<ClassifyResult> {
  const client = await aiClient(repo);
  const { items } = await aiSettings(repo);
  return classifyUnknown(repo, client && new ClaudeClassifier(client), { items });
}

export type ImportOutcome = Awaited<ReturnType<typeof importFile>> & {
  /** 自動分類の結果。自動分類をしない設定・新しい明細がないときは null */
  ai: ClassifyResult | null;
  /** 取り込みは済んだが、AI の分類に失敗した理由 */
  aiError: string | null;
};

/** 取り込んで、設定に応じて自動分類する。分類の失敗で取り込みを失敗にはしない */
export async function importAndClassify(
  repo: LedgerRepository,
  fileName: string,
  bytes: Uint8Array,
): Promise<ImportOutcome> {
  const summary = await importFile(await loadImporters(repo), repo, fileName, bytes);
  return { ...summary, ...(await linkAndClassify(repo, summary)) };
}

async function linkAndClassify(
  repo: LedgerRepository,
  { batchId, newCount }: Pick<ImportSummary, "batchId" | "newCount">,
) {
  if (newCount === 0) return { ai: null, aiError: null };
  await linkOrders(repo, SHOPS, batchId);
  try {
    return { ai: (await aiSettings(repo)).auto ? await classify(repo) : null, aiError: null };
  } catch (e) {
    return { ai: null, aiError: errorMessage(e) };
  }
}

/** 通販の注文を取り込み、カードなどの請求と結びつけて分類する。新しく入った明細の数を返す */
export async function importOrders(
  repo: LedgerRepository,
  shop: Shop,
  orders: readonly Order[],
): Promise<number> {
  if (orders.length === 0) return 0;
  const summary = await repo.importEntries({
    sourceKind: shop.sourceKind,
    sourceLabel: `${shop.name}（購入履歴）`,
    fileName: `${shop.name}の購入履歴`,
    entries: orders.flatMap((o) => orderEntries(shop, o)),
    errorCount: 0,
  });
  await finishImport(repo, summary);
  await linkAndClassify(repo, summary);
  return summary.newCount;
}
