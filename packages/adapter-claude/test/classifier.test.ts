import { describe, expect, it } from "vitest";
import { ClaudeApiClient, ClaudeClassifier, type ClaudeModel } from "../src";

const categories = [
  { id: 3, kind: "expense" as const, label: "食費 / 食料品" },
  { id: 9, kind: "income" as const, label: "給与" },
];
const stores = [
  { store: "スーパーみどり", kind: "expense" as const },
  { store: "XYZ", kind: "expense" as const },
];

function setup(reply: unknown, opts: { status?: number; stop?: string; model?: ClaudeModel } = {}) {
  const bodies: { messages: { content: string }[]; model: string }[] = [];
  const fetch = (async (_url: unknown, init: RequestInit) => {
    bodies.push(JSON.parse(init.body as string));
    const status = opts.status ?? 200;
    const body =
      status === 200
        ? {
            id: "msg_1",
            type: "message",
            role: "assistant",
            model: "m",
            content: [{ type: "text", text: JSON.stringify(reply) }],
            stop_reason: opts.stop ?? "end_turn",
            usage: { input_tokens: 1, output_tokens: 1 },
          }
        : { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } };
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;
  return { classifier: new ClaudeClassifier(new ClaudeApiClient("test-key", opts.model, fetch)), bodies };
}

describe("ClaudeClassifier", () => {
  it("番号で対応付け、0 は判断できない扱いにする", async () => {
    const { classifier, bodies } = setup({
      results: [
        { n: 2, category: 0 },
        { n: 1, category: 3 },
      ],
    });
    expect(await classifier.classify(stores, categories)).toEqual([3, null]);
    expect(bodies[0]).toMatchObject({ model: "claude-opus-5-6", fallbacks: "default" });
    const sent = JSON.parse(bodies[0]?.messages[0]?.content ?? "");
    expect(sent.stores).toEqual([
      { n: 1, kind: "expense", name: "スーパーみどり" },
      { n: 2, kind: "expense", name: "XYZ" },
    ]);
  });

  it("Haiku には fallbacks を付けない", async () => {
    const { classifier, bodies } = setup({ results: [{ n: 1, category: 3 }] }, { model: "claude-haiku-5-5" });
    await classifier.classify(stores.slice(0, 1), categories);
    expect(bodies[0]).not.toHaveProperty("fallbacks");
  });

  it("答えの抜け・途中で終わった答えは使わない", async () => {
    const missing = setup({ results: [{ n: 1, category: 3 }] });
    await expect(missing.classifier.classify(stores, categories)).rejects.toThrow("抜け");
    const cut = setup({ results: [] }, { stop: "max_tokens" });
    await expect(cut.classifier.classify(stores, categories)).rejects.toThrow("max_tokens");
  });

  it("キーが違うときは登録し直すよう伝える", async () => {
    const { classifier } = setup(null, { status: 401 });
    await expect(classifier.classify(stores, categories)).rejects.toThrow("API キーが正しくありません");
  });

  it("お店がなければ呼び出さない", async () => {
    const { classifier, bodies } = setup(null);
    expect(await classifier.classify([], categories)).toEqual([]);
    expect(bodies).toHaveLength(0);
  });
});
