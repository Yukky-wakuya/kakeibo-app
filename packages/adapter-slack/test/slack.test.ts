import { describe, expect, it } from "vitest";
import { isSlackWebhook, SlackNotifier } from "../src";

async function sent(title: string, body: string) {
  const posts: string[] = [];
  await new SlackNotifier(async (json) => void posts.push(json)).send({ title, body });
  return JSON.parse(posts[0] ?? "null");
}

describe("SlackNotifier", () => {
  it("段落ごとに、書式を解釈しない plain_text で送る", async () => {
    expect(await sent("週 <A&B>", "支出 ¥100\n収入 ¥0\n\n・<!channel> *店*")).toEqual({
      text: "週 &lt;A&amp;B&gt;",
      blocks: [
        { type: "header", text: { type: "plain_text", text: "週 <A&B>", emoji: false } },
        { type: "section", text: { type: "plain_text", text: "支出 ¥100\n収入 ¥0", emoji: false } },
        { type: "section", text: { type: "plain_text", text: "・<!channel> *店*", emoji: false } },
      ],
    });
  });

  it("長い段落は上限の内側で区切り、内容を落とさない", async () => {
    const body = "あ".repeat(7000);
    const { blocks } = await sent("t", body);
    const texts = blocks.slice(1).map((b: { text: { text: string } }) => b.text.text);
    expect(texts.every((t: string) => t.length <= 3000)).toBe(true);
    expect(texts.join("")).toBe(body);
  });

  it("Incoming Webhook の URL だけを認める", () => {
    expect(isSlackWebhook("https://hooks.slack.com/services/T0/B0/abc")).toBe(true);
    for (const url of [
      "http://hooks.slack.com/services/T0/B0/abc",
      "https://hooks.slack.com.example.com/services/T0/B0/abc",
      "https://example.com/?https://hooks.slack.com/services/T0/B0/abc",
      "https://hooks.slack.com/services/",
    ])
      expect(isSlackWebhook(url)).toBe(false);
  });
});
