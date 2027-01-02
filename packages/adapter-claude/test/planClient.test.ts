import { describe, expect, it } from "vitest";
import { ClaudeClassifier, ClaudePlanClient, type ClaudePlanRequest } from "../src";

const ok = { is_error: false, api_error_status: null, stop_reason: "end_turn", result: "" };

function setup(output: unknown) {
  const requests: ClaudePlanRequest[] = [];
  const client = new ClaudePlanClient(async (r) => {
    requests.push(r);
    return typeof output === "string" ? output : JSON.stringify(output);
  }, "claude-sonnet-5-6");
  return { client, requests };
}
const text = { system: "s", content: "c", effort: "medium" } as const;

describe("ClaudePlanClient（014）", () => {
  it("分類の答えを構造化出力から読む", async () => {
    // 構造化出力のときの stop_reason は tool_use になる（Claude Code 2.1.355 で確認）
    const { client, requests } = setup({
      ...ok,
      stop_reason: "tool_use",
      structured_output: { results: [{ n: 1, category: 3 }] },
    });
    const answer = await new ClaudeClassifier(client).classify(
      [{ store: "スーパーみどり", kind: "expense" }],
      [{ id: 3, kind: "expense", label: "食費" }],
    );
    expect(answer).toEqual([3]);
    expect(requests[0]).toMatchObject({ model: "claude-sonnet-5-6", effort: "low" });
    expect(requests[0]?.schema).toBeDefined();
  });

  it("文章の答えを返し、途中で終わった答えは使わない", async () => {
    expect(await setup({ ...ok, result: "落ち着いた週" }).client.ask(text)).toBe("落ち着いた週");
    await expect(setup({ ...ok, stop_reason: "max_tokens" }).client.ask(text)).rejects.toThrow("max_tokens");
  });

  it("構造化出力のない答え・JSON でない出力は使わない", async () => {
    await expect(setup(ok).client.ask({ ...text, schema: {} })).rejects.toThrow("決まった形");
    await expect(setup("Warning").client.ask(text)).rejects.toThrow("読み取れません");
    await expect(setup("null").client.ask(text)).rejects.toThrow("読み取れません");
  });

  it("subtype が success でも is_error なら失敗として理由を伝える", async () => {
    const fail = (e: object) => setup({ subtype: "success", is_error: true, ...e }).client.ask(text);
    await expect(fail({ api_error: "no_credential" })).rejects.toThrow("claude auth login");
    await expect(fail({ api_error_status: 401 })).rejects.toThrow("claude auth login");
    await expect(fail({ result: "You've hit your session limit · resets 3pm" })).rejects.toThrow(
      /利用上限.*resets 3pm/,
    );
    await expect(fail({ api_error_status: 404, result: "no model" })).rejects.toThrow("no model");
  });
});
