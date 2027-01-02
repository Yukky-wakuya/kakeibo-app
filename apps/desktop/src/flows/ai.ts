import {
  CLAUDE_MODELS,
  ClaudeApiClient,
  type ClaudeClient,
  ClaudePlanClient,
  DEFAULT_MODEL,
} from "@oiko/adapter-claude";
import type { LedgerRepository } from "@oiko/core";
import { claudePlanAsk, claudePlanStatus } from "../platform/claudeCode";
import { claudeApiKey } from "../platform/secrets";
import { isTestDatabase } from "../services";

/** plan は契約の利用枠（Claude Code 経由）、api は使った分だけ料金がかかる API */
export type AiProvider = "plan" | "api";

export const AI_PROVIDER = "ai.provider";
export const AI_MODEL = "ai.model";
export const AI_AUTO = "ai.auto";
/** 通販で買った商品の名前を AI に送る */
export const AI_ITEMS = "ai.items";

export async function aiSettings(repo: LedgerRepository) {
  const saved = await repo.getSetting(AI_MODEL);
  const provider: AiProvider = (await repo.getSetting(AI_PROVIDER)) === "api" ? "api" : "plan";
  return {
    provider,
    model: CLAUDE_MODELS.find((m) => m.id === saved)?.id ?? DEFAULT_MODEL,
    auto: (await repo.getSetting(AI_AUTO)) !== "off",
    items: (await repo.getSetting(AI_ITEMS)) === "on",
  };
}

/**
 * 設定に合う AI の呼び出し口。用意ができていなければ null。
 * 契約の枠が使えないときも、料金のかかる API には切り替えない
 */
export async function aiClient(repo: LedgerRepository): Promise<ClaudeClient | null> {
  if (isTestDatabase()) return null;
  const { provider, model } = await aiSettings(repo);
  if (provider === "plan")
    // ログイン切れなどは、実際に聞くときに理由を付けて失敗させる
    return (await claudePlanStatus()) === "missing" ? null : new ClaudePlanClient(claudePlanAsk, model);
  const key = await claudeApiKey();
  return key ? new ClaudeApiClient(key, model) : null;
}
