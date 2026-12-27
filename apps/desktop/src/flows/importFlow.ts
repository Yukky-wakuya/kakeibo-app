import { CLAUDE_MODELS, ClaudeClassifier, DEFAULT_MODEL } from "@oiko/adapter-claude";
import { type ClassifyResult, classifyUnknown, importFile, type LedgerRepository } from "@oiko/core";
import { errorMessage } from "../format";
import { claudeApiKey } from "../platform/secrets";
import { isTestDatabase } from "../services";
import { loadImporters } from "./importers";

export const AI_MODEL = "ai.model";
export const AI_AUTO = "ai.auto";

export async function aiSettings(repo: LedgerRepository) {
  const saved = await repo.getSetting(AI_MODEL);
  return {
    model: CLAUDE_MODELS.find((m) => m.id === saved)?.id ?? DEFAULT_MODEL,
    auto: (await repo.getSetting(AI_AUTO)) !== "off",
  };
}

/** ルール・過去の取引で分類し、残ったお店だけを AI に聞く。キーがなければ AI は使わない */
export async function classify(repo: LedgerRepository): Promise<ClassifyResult> {
  const key = isTestDatabase() ? null : await claudeApiKey();
  const { model } = await aiSettings(repo);
  return classifyUnknown(repo, key ? new ClaudeClassifier(key, model) : null);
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
