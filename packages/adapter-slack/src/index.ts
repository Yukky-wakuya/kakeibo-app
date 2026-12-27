import type { Notifier, Report } from "@oiko/core";

/** Block Kit の上限（header は 150 字、section は 3,000 字、1 通は 50 ブロック） */
const HEADER_MAX = 150;
const SECTION_MAX = 3000;
const BLOCKS_MAX = 50;

/** Incoming Webhook の URL か */
export const isSlackWebhook = (url: string) =>
  /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+$/.test(url);

/** `text` は書式が解釈されるため、制御文字を実体参照にする */
const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const plain = (text: string) => ({ type: "plain_text", text, emoji: false });

/** Slack の Incoming Webhook に送る。post は JSON を Webhook に POST する関数（URL は知らない） */
export class SlackNotifier implements Notifier {
  constructor(private readonly post: (json: string) => Promise<void>) {}

  async send({ title, body }: Report): Promise<void> {
    const sections = body
      .split("\n\n")
      .filter(Boolean)
      .flatMap((p) => {
        const chars = [...p];
        const size = SECTION_MAX / 2; // 絵文字などは 2 単位で数えられうるため、余裕を持って区切る
        return Array.from({ length: Math.ceil(chars.length / size) }, (_, i) =>
          chars.slice(i * size, (i + 1) * size).join(""),
        );
      });
    await this.post(
      JSON.stringify({
        text: escapeText(title),
        blocks: [
          { type: "header", text: plain(title.slice(0, HEADER_MAX)) },
          ...sections.slice(0, BLOCKS_MAX - 1).map((s) => ({ type: "section", text: plain(s) })),
        ],
      }),
    );
  }
}
