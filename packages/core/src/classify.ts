import { type Category, type ClassifiableCategory, categoryKindOf } from "./model";
import type { CategoryClassifier, LedgerRepository } from "./ports";

/** お店の表記ゆれ（全角・半角、大文字・小文字、空白）を吸収した、分類ルールのキー */
export const storeKey = (store: string) => store.normalize("NFKC").toUpperCase().replace(/\s+/g, " ").trim();

/** 個人名を含みうる明細。外部の AI には送らない */
export const isPersonalTransfer = (store: string) => /振込|振り込み|フリコミ|送金/.test(storeKey(store));

/** 分類先にできるカテゴリ（隠したものは除く） */
export function classifiableCategories(categories: readonly Category[]): ClassifiableCategory[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return categories.flatMap((c) => {
    const parent = c.parentId === null ? null : byId.get(c.parentId);
    if (c.hidden || parent?.hidden) return [];
    return [{ id: c.id, kind: c.kind, label: parent ? `${parent.name} / ${c.name}` : c.name }];
  });
}

export interface ClassifyResult {
  /** カテゴリが付いた取引の件数（ルール・過去の取引・AI の合計） */
  categorized: number;
  /** AI に聞いたお店の数 */
  asked: number;
  /** AI が分類できたお店の数 */
  decided: number;
  /** 個人名を含みうる、または商品名を送らない設定のため、送らなかったお店・商品の数 */
  withheld: number;
}

/** 1 回の呼び出しで聞くお店の数 */
const BATCH = 100;

/** 分類ルール → 過去の取引 → AI の順に未分類の取引へカテゴリを付ける。AI の答えはルールとして固定する。 */
export async function classifyUnknown(
  repo: LedgerRepository,
  classifier: CategoryClassifier | null,
  /** 通販で買った商品の名前を AI に送ってよいか */
  { items = false }: { items?: boolean } = {},
): Promise<ClassifyResult> {
  let categorized = (await repo.applyCategoryRules()) + (await repo.fillCategoriesFromHistory());
  const result = { asked: 0, decided: 0, withheld: 0 };
  if (!classifier) return { ...result, categorized };

  const unknown = await repo.listUnclassifiedStores();
  const targets = unknown.filter((s) => (s.isItem ? items : !isPersonalTransfer(s.store)));
  result.withheld = unknown.length - targets.length;
  if (targets.length === 0) return { ...result, categorized };

  const categories = classifiableCategories(await repo.listCategories());
  const kindById = new Map(categories.map((c) => [c.id, c.kind]));
  for (let i = 0; i < targets.length; i += BATCH) {
    const part = targets.slice(i, i + BATCH);
    const answers = await classifier.classify(
      part.map((s) => ({ store: s.store, kind: categoryKindOf(s.kind) })),
      categories,
    );
    const rules = part.map((s, n) => {
      const id = answers[n] ?? null;
      const valid = id !== null && kindById.get(id) === categoryKindOf(s.kind);
      return { storeKey: s.storeKey, store: s.store, kind: s.kind, categoryId: valid ? id : null };
    });
    await repo.saveAiCategoryRules(rules);
    categorized += await repo.applyCategoryRules();
    result.asked += part.length;
    result.decided += rules.filter((r) => r.categoryId !== null).length;
  }
  return { ...result, categorized };
}
