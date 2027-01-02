import { ClaudeClassifier } from "@oiko/adapter-claude";
import { type ClassifyResult, classifyUnknown, importFile, type LedgerRepository } from "@oiko/core";
import { errorMessage } from "../format";
import { aiClient, aiSettings } from "./ai";
import { loadImporters } from "./importers";

/** ルール・過去の取引で分類し、残ったお店だけを AI に聞く。AI の用意がなければ AI は使わない */
export async function classify(repo: LedgerRepository): Promise<ClassifyResult> {
  const client = await aiClient(repo);
  return classifyUnknown(repo, client && new ClaudeClassifier(client));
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
  if (summary.newCount === 0) return { ...summary, ai: null, aiError: null };
  try {
    const ai = (await aiSettings(repo)).auto ? await classify(repo) : null;
    return { ...summary, ai, aiError: null };
  } catch (e) {
    return { ...summary, ai: null, aiError: errorMessage(e) };
  }
}
