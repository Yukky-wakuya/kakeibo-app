/** 支出を「二人共通」と個人に振り分ける（週間レポート）。カテゴリごとに決まる */
import type { Category } from "./model";

export const SHARED = "二人共通";
export const UNASSIGNED = "割り振りなし";

export interface OwnerSettings {
  /** 個人の名前 */
  people: string[];
  /** 利用者が決めた割り振り。カテゴリ ID → SHARED・UNASSIGNED・個人の名前 */
  assigned: Record<string, string>;
}

const norm = (s: string) => s.normalize("NFKC");

/** 支出の割り振り先の一覧（表示の順） */
export const ownerLabels = ({ people }: OwnerSettings) => [SHARED, ...people, UNASSIGNED];

/**
 * カテゴリの割り振り先を返す関数を作る。順に、利用者の指定 → カテゴリの名前（「2人の食費」「はなこの食費」など）→
 * 大カテゴリの指定・名前。どれでも決まらなければ UNASSIGNED
 */
export function ownerResolver(categories: readonly Category[], settings: OwnerSettings) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const labels = ownerLabels(settings);
  // 名前が別の名前を含むときは長いほうを優先する
  const people = [...settings.people].sort((a, b) => b.length - a.length);
  const own = (c: Category) => {
    const chosen = settings.assigned[c.id];
    if (chosen !== undefined && labels.includes(chosen)) return chosen;
    const name = norm(c.name);
    return people.find((p) => name.includes(norm(p))) ?? (/2人|二人|ふたり|共通/.test(name) ? SHARED : null);
  };
  return (categoryId: number | null): string => {
    const c = categoryId === null ? undefined : byId.get(categoryId);
    const parent = c?.parentId == null ? undefined : byId.get(c.parentId);
    return (c && own(c)) ?? (parent && own(parent)) ?? UNASSIGNED;
  };
}
