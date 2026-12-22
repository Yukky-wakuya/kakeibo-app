import type { Category } from "@oiko/core";

/**
 * 系列の色（dataviz の参照パレット 8 色を固定順で。白い面に対して隣接の CVD ΔE ≥ 11.8、通常視 ΔE ≥ 20.5 で検証済み。
 * 3:1 に届かない色があるため、名前と値を必ず文字で添える）
 */
export const PALETTE = [
  "#257de0",
  "#f47230",
  "#00b894",
  "#f2a600",
  "#ee7fac",
  "#008a17",
  "#6a4ce2",
  "#ec4647",
] as const;

/** 「ほか」「未分類」用の中立色（系列の色は使わない） */
export const NEUTRAL = "#a8a49b";

/** カテゴリ名からの既定のアイコン（Zaim の標準カテゴリと、よくある名前） */
const ICON_HINTS: [RegExp, string][] = [
  [/食|ごはん|外食|グルメ/, "🍚"],
  [/カフェ|コーヒー/, "☕"],
  [/日用|雑貨|消耗/, "🧻"],
  [/交通|電車|バス|タクシー/, "🚃"],
  [/車|ガソリン|駐車/, "🚗"],
  [/交際|プレゼント|贈/, "🎁"],
  [/エンタメ|趣味|娯楽|レジャー/, "🎮"],
  [/教育|教養|書籍|本|学/, "📚"],
  [/美容|衣服|服|ファッション/, "👕"],
  [/医療|保険|病院|薬/, "💊"],
  [/通信|インターネット|携帯|スマホ/, "📱"],
  [/水道|光熱|電気|ガス/, "💡"],
  [/住|家賃|ローン/, "🏠"],
  [/税|社会保険/, "🧾"],
  [/サブスク/, "🔁"],
  [/大型|家電|家具/, "📦"],
  [/ペット/, "🐾"],
  [/子|育児|ベビー/, "🧸"],
  [/旅|旅行/, "✈️"],
  [/給与|給料/, "💴"],
  [/賞与|ボーナス/, "💰"],
  [/副業|事業/, "💼"],
  [/臨時|お小遣い/, "🪙"],
  [/投資|配当|利息/, "📈"],
];

/** カテゴリ画面で候補として並べる絵文字 */
export const ICON_CHOICES = [
  "🍚",
  "🍞",
  "🍱",
  "☕",
  "🍺",
  "🛒",
  "🧻",
  "🚃",
  "🚗",
  "⛽",
  "✈️",
  "🏠",
  "💡",
  "📱",
  "💻",
  "👕",
  "💄",
  "💊",
  "🏥",
  "📚",
  "🎮",
  "🎬",
  "🎁",
  "🍻",
  "🐾",
  "🧸",
  "🔁",
  "🧾",
  "📦",
  "💴",
  "💰",
  "💼",
  "📈",
  "🪙",
  "❓",
] as const;

export function defaultIcon(name: string): string | null {
  return ICON_HINTS.find(([re]) => re.test(name))?.[1] ?? null;
}

export interface CategoryStyle {
  color: string;
  icon: string | null;
}

/**
 * 大カテゴリごとの色とアイコン（設定がなければ既定）。既定の色は種類ごとの並び順でパレットを固定に割り当て、
 * 9 番目以降は中立色（色を使い回さない）。内訳は親の大カテゴリと同じ。
 */
export function categoryStyles(
  categories: readonly Category[],
): (categoryId: number | null) => CategoryStyle {
  const tops = categories.filter((c) => c.parentId === null);
  const byId = new Map<number, CategoryStyle>();
  for (const kind of ["expense", "income"] as const) {
    tops
      .filter((c) => c.kind === kind)
      .forEach((c, i) => {
        byId.set(c.id, {
          color: c.color ?? PALETTE[i] ?? NEUTRAL,
          icon: c.icon ?? defaultIcon(c.name),
        });
      });
  }
  const parent = new Map(categories.map((c) => [c.id, c.parentId]));
  return (id) => {
    if (id === null) return { color: NEUTRAL, icon: null };
    const top = parent.get(id) ?? id;
    return byId.get(top) ?? { color: NEUTRAL, icon: null };
  };
}
