import type { ClaudePlanRequest } from "@oiko/adapter-claude";
import { invoke } from "@tauri-apps/api/core";

/** この PC の Claude Code の状態。ready は契約（Pro・Max など）でログイン済み */
export type PlanStatus = "missing" | "signed-out" | "not-plan" | "ready";

export const claudePlanStatus = () => invoke<PlanStatus>("claude_plan_status");
/** 契約の利用枠で 1 回だけ聞き、Claude Code が書いた JSON を返す（契約以外の認証なら Rust が止める） */
export const claudePlanAsk = (request: ClaudePlanRequest) => invoke<string>("claude_plan_ask", { request });
