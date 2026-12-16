import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeText } from "../src/encoding";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/zaim/${name}`, import.meta.url)));

describe("decodeText", () => {
  it("UTF-8 をそのまま読む", () => {
    const r = decodeText(fixture("sample-utf8.csv"));
    expect(r.encoding).toBe("utf-8");
    expect(r.text.startsWith("日付,方法")).toBe(true);
  });

  it("BOM 付き UTF-8 の BOM を取り除く", () => {
    const body = new TextEncoder().encode("日付,方法");
    const r = decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...body]));
    expect(r.encoding).toBe("utf-8-bom");
    expect(r.text).toBe("日付,方法");
  });

  it("Shift_JIS を判別して文字化けなく読む", () => {
    const r = decodeText(fixture("sample-sjis.csv"));
    expect(r.encoding).toBe("shift_jis");
    expect(r.text).toBe(decodeText(fixture("sample-utf8.csv")).text);
  });
});
