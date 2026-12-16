import type { PersonRule, RuleField } from "./model";

/** ルール照合の対象となる取引の属性 */
export interface RuleTarget {
  fromAccount: string | null;
  toAccount: string | null;
  store: string;
  category: string | null;
  subcategory: string | null;
  memo: string;
  item: string;
}

/** メモ中の `#タグ` を取り出す */
export function extractTags(memo: string): string[] {
  return Array.from(memo.matchAll(/#([^\s#]+)/g), (m) => m[1] as string);
}

function valuesFor(field: RuleField, t: RuleTarget): string[] {
  switch (field) {
    case "account":
      return [t.fromAccount, t.toAccount].filter((v): v is string => v !== null);
    case "store":
      return [t.store];
    case "category":
      return t.category === null ? [] : [t.category];
    case "subcategory":
      return t.subcategory === null ? [] : [t.subcategory];
    case "tag":
      return extractTags(t.memo);
    case "item":
      return [t.item];
  }
}

export function ruleMatches(rule: PersonRule, target: RuleTarget): boolean {
  const pattern = rule.pattern.trim();
  if (pattern === "") return false;
  return valuesFor(rule.field, target).some((v) =>
    rule.match === "exact" ? v.trim() === pattern : v.includes(pattern),
  );
}

/** 優先順位（priority の昇順）で最初に一致したルールの負担者を返す。なければ null。 */
export function resolvePerson(rules: readonly PersonRule[], target: RuleTarget): number | null {
  const sorted = [...rules].sort((a, b) => a.priority - b.priority || a.id - b.id);
  return sorted.find((r) => ruleMatches(r, target))?.personId ?? null;
}
