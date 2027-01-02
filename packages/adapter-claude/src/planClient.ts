import { type ClaudeClient, type ClaudeModel, type ClaudeRequest, DEFAULT_MODEL } from "./client";

export interface ClaudePlanRequest extends ClaudeRequest {
  model: ClaudeModel;
}

/** `claude -p --output-format json` の出力のうち、使う項目だけ */
interface PlanResult {
  is_error?: boolean;
  api_error_status?: number | null;
  api_error?: string;
  stop_reason?: string | null;
  result?: string;
  structured_output?: unknown;
}

/**
 * 利用者の PC の Claude Code を通して呼び出す（契約の利用枠を使う）。
 * 起動は run に任せる。run は Claude Code が書いた JSON をそのまま返す
 */
export class ClaudePlanClient implements ClaudeClient {
  constructor(
    private readonly run: (request: ClaudePlanRequest) => Promise<string>,
    private readonly model: ClaudeModel = DEFAULT_MODEL,
  ) {}

  async ask(request: ClaudeRequest): Promise<string> {
    const r = parse(await this.run({ ...request, model: this.model }));
    if (r.is_error !== false) throw new Error(reason(r));
    if (request.schema) {
      if (r.structured_output == null)
        throw new Error("AI が決まった形で答えませんでした。もう一度お試しください");
      return JSON.stringify(r.structured_output);
    }
    if (r.stop_reason !== "end_turn")
      throw new Error(`AI の答えを使えませんでした（${r.stop_reason}）。もう一度お試しください`);
    return r.result ?? "";
  }
}

function parse(output: string): PlanResult {
  try {
    const value: unknown = JSON.parse(output);
    if (value && typeof value === "object") return value;
  } catch {}
  throw new Error("Claude Code の答えを読み取れませんでした。Claude Code を更新してお試しください");
}

function reason({ api_error, api_error_status: status, result = "" }: PlanResult): string {
  if (api_error === "no_credential" || status === 401)
    return "Claude Code のログインが切れています。ターミナルで claude auth login を実行してください";
  // 枠が戻る時刻は Claude Code の文にだけ書かれているため、そのまま添える
  if (status === 429 || /hit your .*limit/i.test(result))
    return `Claude の契約の利用上限に達しました。時間をおいてお試しください（${result}）`;
  return `Claude Code のエラー: ${result || "理由は分かりません"}`;
}
