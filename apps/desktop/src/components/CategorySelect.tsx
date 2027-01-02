import type { Category, CategoryKind } from "@oiko/core";
import { categoryStyles } from "../categoryStyle";

/** 先頭に並べる「よく使う」の数 */
const FREQUENT = 5;

/** カテゴリの選択肢。隠したカテゴリは、いま選ばれているものだけ出す */
export function CategorySelect(props: {
  id?: string;
  categories: Category[];
  kind: CategoryKind;
  value: number | null;
  onChange: (id: number | null) => void;
  noneLabel?: string;
  /** よく使う順のカテゴリの id */
  frequent?: readonly number[];
}) {
  return (
    <select
      id={props.id}
      value={props.value ?? ""}
      onChange={(e) => props.onChange(e.target.value === "" ? null : Number(e.target.value))}
    >
      <option value="">{props.noneLabel ?? "（未分類）"}</option>
      <CategoryOptions
        categories={props.categories}
        kind={props.kind}
        value={props.value}
        frequent={props.frequent}
      />
    </select>
  );
}

/** 一覧では行の数だけ呼ばれるため、同じカテゴリの配列からは 1 度だけ作る */
const styleCache = new WeakMap<readonly Category[], ReturnType<typeof categoryStyles>>();
function styleOf(categories: readonly Category[]) {
  const style = styleCache.get(categories) ?? categoryStyles(categories);
  styleCache.set(categories, style);
  return style;
}

export function CategoryOptions({
  categories,
  kind,
  value,
  frequent = [],
}: {
  categories: Category[];
  kind: CategoryKind;
  value: number | null;
  frequent?: readonly number[] | undefined;
}) {
  const style = styleOf(categories);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const chosen = byId.get(value ?? 0);
  const shown = (c: Category) => !c.hidden || c.id === value || c.id === chosen?.parentId;
  const option = (c: Category) => {
    const parent = byId.get(c.parentId ?? 0);
    const icon = style(c.id).icon;
    return (
      <option key={c.id} value={c.id}>
        {icon ? `${icon} ` : ""}
        {parent ? `${parent.name} / ` : ""}
        {c.name}
      </option>
    );
  };
  const top = frequent
    .map((id) => byId.get(id))
    .filter((c): c is Category => c?.kind === kind && !c.hidden && !byId.get(c.parentId ?? 0)?.hidden)
    .slice(0, FREQUENT);
  return (
    <>
      {top.length > 0 && <optgroup label="よく使う">{top.map(option)}</optgroup>}
      {categories
        .filter((c) => c.kind === kind && c.parentId === null && shown(c))
        .map((t) => (
          <optgroup key={t.id} label={t.name}>
            {option(t)}
            {categories.filter((c) => c.parentId === t.id && shown(c)).map(option)}
          </optgroup>
        ))}
    </>
  );
}
