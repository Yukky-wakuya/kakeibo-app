import Anthropic from "@anthropic-ai/sdk";

/** 選べるモデル。料金は 100 万トークンあたりの米ドル（2026-12 時点の公式価格） */
export const CLAUDE_MODELS = [
  { id: "claude-opus-5-6", label: "Claude Opus 5.6", input: 4, output: 20 },
  { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6", input: 2, output: 10 },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", input: 0.1, output: 0.5 },
] as const;
export type ClaudeModel = (typeof CLAUDE_MODELS)[number]["id"];
export const DEFAULT_MODEL: ClaudeModel = "claude-opus-5-6";

export interface ClaudeRequest {
  system: string;
  content: string;
  effort: "low" | "medium";
  /** 指定すると、答えはこの JSON Schema に合う JSON になる */
  schema?: Record<string, unknown>;
}

/** 1 往復だけの呼び出し。最後まで書かれた答えの文章を返し、失敗は利用者に見せる日本語のエラーにする */
export interface ClaudeClient {
  ask(request: ClaudeRequest): Promise<string>;
}

/** Claude API で呼び出す（使った分だけ料金がかかる） */
export class ClaudeApiClient implements ClaudeClient {
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    private readonly model: ClaudeModel = DEFAULT_MODEL,
    fetch?: typeof globalThis.fetch,
  ) {
    // 利用者自身のキーを、利用者の PC のアプリ内だけで使うため、ブラウザー環境での利用を許可する
    this.client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, ...(fetch ? { fetch } : {}) });
  }

  async ask({ system, content, effort, schema }: ClaudeRequest): Promise<string> {
    const response = await this.send(system, content, {
      effort,
      ...(schema ? { format: { type: "json_schema" as const, schema } } : {}),
    });
    if (response.stop_reason !== "end_turn")
      throw new Error(`AI の答えを使えませんでした（${response.stop_reason}）。もう一度お試しください`);
    return response.content.findLast((b) => b.type === "text")?.text ?? "";
  }

  private async send(system: string, content: string, output_config: Anthropic.Beta.BetaOutputConfig) {
    try {
      return await this.client.beta.messages.create({
        model: this.model,
        max_tokens: 16000,
        system,
        messages: [{ role: "user", content }],
        output_config,
        // 安全上の理由で断られたときは、サーバー側で別のモデルに引き継ぐ（Haiku は非対応）
        ...(this.model === "claude-haiku-5-5"
          ? {}
          : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
      });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError)
        throw new Error("Claude の API キーが正しくありません。「AI 分類」で登録し直してください");
      if (e instanceof Anthropic.PermissionDeniedError)
        throw new Error("この API キーには、選んだモデルを使う権限がありません");
      if (e instanceof Anthropic.RateLimitError)
        throw new Error("Claude API の利用上限に達しました。時間をおいてお試しください");
      if (e instanceof Anthropic.APIConnectionError) throw new Error("Claude API に接続できませんでした");
      if (e instanceof Anthropic.APIError) throw new Error(`Claude API のエラー: ${e.message}`);
      throw e;
    }
  }
}
