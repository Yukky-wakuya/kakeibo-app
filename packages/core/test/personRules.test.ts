import { describe, expect, it } from "vitest";
import type { PersonRule } from "../src/model";
import { extractTags, type RuleTarget, resolvePerson } from "../src/personRules";

const TARO = 1;
const HANA = 2;
const BOTH = 3;

const target = (over: Partial<RuleTarget> = {}): RuleTarget => ({
  fromAccount: "たろうのカード",
  toAccount: null,
  store: "",
  category: "食費",
  subcategory: "2人の食費",
  memo: "",
  item: "",
  ...over,
});

let nextId = 1;
const rule = (r: Omit<PersonRule, "id">): PersonRule => ({ id: nextId++, ...r });

describe("extractTags", () => {
  it("メモから #タグ を取り出す", () => {
    expect(extractTags(" #はなちゃん #ふたりでごはん")).toEqual(["はなちゃん", "ふたりでごはん"]);
    expect(extractTags("タグなし")).toEqual([]);
  });
});

describe("resolvePerson", () => {
  const rules = [
    rule({ field: "tag", match: "exact", pattern: "はなちゃん", personId: HANA, priority: 1 }),
    rule({ field: "store", match: "contains", pattern: "Suica（携帯決済）", personId: HANA, priority: 2 }),
    rule({ field: "account", match: "exact", pattern: "モバイルSuica", personId: TARO, priority: 3 }),
    rule({ field: "subcategory", match: "contains", pattern: "2人", personId: BOTH, priority: 4 }),
  ];

  it("タグで判定する", () => {
    expect(resolvePerson(rules, target({ memo: " #はなちゃん", subcategory: "2人の食費" }))).toBe(HANA);
  });

  it("名義の違う Suica を口座とお店で見分ける", () => {
    expect(resolvePerson(rules, target({ store: "Suica（携帯決済）", subcategory: "電車" }))).toBe(HANA);
    expect(
      resolvePerson(rules, target({ fromAccount: "モバイルSuica", store: "交通機関", subcategory: "電車" })),
    ).toBe(TARO);
  });

  it("優先順位の高いルールが勝つ", () => {
    const reversed = rules.map((r, i) => ({ ...r, priority: 10 - i }));
    expect(resolvePerson(reversed, target({ memo: " #はなちゃん", subcategory: "2人の食費" }))).toBe(BOTH);
  });

  it("どれにも当てはまらなければ null", () => {
    expect(resolvePerson(rules, target({ subcategory: "消耗品" }))).toBeNull();
  });

  it("空のパターンは何にも一致しない", () => {
    expect(
      resolvePerson(
        [rule({ field: "store", match: "contains", pattern: " ", personId: TARO, priority: 0 })],
        target(),
      ),
    ).toBeNull();
  });
});
