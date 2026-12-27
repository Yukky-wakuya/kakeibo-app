import type { Category, CategoryKind } from "@oiko/core";

/** カテゴリの選択肢。隠したカテゴリは、いま選ばれているものだけ出す */
export function CategorySelect(props: {
  id?: string;
  categories: Category[];
  kind: CategoryKind;
  value: number | null;
  onChange: (id: number | null) => void;
  noneLabel?: string;
}) {
  return (
    <select
      id={props.id}
      value={props.value ?? ""}
      onChange={(e) => props.onChange(e.target.value === "" ? null : Number(e.target.value))}
    >
      <option value="">{props.noneLabel ?? "（未分類）"}</option>
      <CategoryOptions categories={props.categories} kind={props.kind} value={props.value} />
    </select>
  );
}

export function CategoryOptions({
  categories,
  kind,
  value,
}: {
  categories: Category[];
  kind: CategoryKind;
  value: number | null;
}) {
  const chosen = categories.find((c) => c.id === value);
  const shown = (c: Category) => !c.hidden || c.id === value || c.id === chosen?.parentId;
  return categories
    .filter((c) => c.kind === kind && c.parentId === null && shown(c))
    .map((t) => (
      <optgroup key={t.id} label={t.name}>
        <option value={t.id}>{t.name}</option>
        {categories
          .filter((c) => c.parentId === t.id && shown(c))
          .map((c) => (
            <option key={c.id} value={c.id}>
              {t.name} / {c.name}
            </option>
          ))}
      </optgroup>
    ));
}
