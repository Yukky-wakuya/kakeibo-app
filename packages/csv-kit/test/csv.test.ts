import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseCsv, writeCsv } from "../src/csv";

describe("parseCsv", () => {
  it("引用符・カンマ・エスケープ・引用内改行・CRLF を扱う", () => {
    const text = 'a,"b,c","d ""e"""\r\n1,"2\n3",\r\n';
    expect(parseCsv(text)).toEqual([
      { line: 1, fields: ["a", "b,c", 'd "e"'] },
      { line: 2, fields: ["1", "2\n3", ""] },
    ]);
  });

  it("末尾に改行がなくても最後の行を返す", () => {
    expect(parseCsv("x,y").map((r) => r.fields)).toEqual([["x", "y"]]);
  });

  it("空行は読み飛ばす", () => {
    expect(parseCsv("a\n\nb\n").map((r) => r.fields)).toEqual([["a"], ["b"]]);
  });

  it("閉じられていない引用符はエラー", () => {
    expect(() => parseCsv('a,"b\n')).toThrow(/引用符/);
  });
});

describe("writeCsv", () => {
  it("必要なときだけ引用する", () => {
    expect(writeCsv([["a", "b,c", 'q"', "x\ny", ""]])).toBe('a,"b,c","q""","x\ny",\n');
  });

  it("書いて読むと元に戻る（性質）", () => {
    const field = fc.string({ unit: fc.constantFrom("a", "あ", ",", '"', "\n", "\r", " ", "1") });
    const rows = fc
      .array(fc.array(field, { minLength: 1, maxLength: 5 }), { minLength: 1, maxLength: 10 })
      // 単一の空フィールドだけの行は空行と区別できないため除外
      .filter((rs) => rs.every((r) => !(r.length === 1 && r[0] === "")));
    fc.assert(
      fc.property(rows, (rs) => {
        expect(parseCsv(writeCsv(rs)).map((r) => r.fields)).toEqual(rs);
      }),
    );
  });
});
