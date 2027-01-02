import type { WeeklyFacts } from "@oiko/core";
import { describe, expect, it } from "vitest";
import { ClaudeApiClient, ClaudeReportWriter } from "../src";

const facts: WeeklyFacts = {
  from: "2026-12-14",
  to: "2026-12-20",
  count: 1,
  income: 0,
  expense: 800,
  previousIncome: 0,
  previousExpense: 0,
  categories: [{ name: "食費", amount: 800, previous: 0 }],
  budgets: [],
  largest: [],
};

function setup(text: string, stop = "end_turn") {
  const bodies: { messages: { content: string }[] }[] = [];
  const fetch = (async (_url: unknown, init: RequestInit) => {
    bodies.push(JSON.parse(init.body as string));
    const body = {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "m",
      content: [{ type: "text", text }],
      stop_reason: stop,
      usage: { input_tokens: 1, output_tokens: 1 },
    };
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;
  return { writer: new ClaudeReportWriter(new ClaudeApiClient("test-key", undefined, fetch)), bodies };
}

describe("ClaudeReportWriter", () => {
  it("集計を渡し、コメントの前後の空白を除いて返す", async () => {
    const { writer, bodies } = setup("\n落ち着いた週でした。\n");
    expect(await writer.comment(facts)).toBe("落ち着いた週でした。");
    expect(JSON.parse(bodies[0]?.messages[0]?.content ?? "")).toEqual(facts);
  });
  it("断られた・途中で切れた・空の答えは使わない", async () => {
    await expect(setup("途中", "max_tokens").writer.comment(facts)).rejects.toThrow("max_tokens");
    await expect(setup("", "refusal").writer.comment(facts)).rejects.toThrow("refusal");
    await expect(setup(" ").writer.comment(facts)).rejects.toThrow("空");
  });
});
