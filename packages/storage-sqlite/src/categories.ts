import type { Category, CategoryRepository, CategoryUpdate, NewCategory } from "@oiko/core";
import type { SqlDriver } from "./driver";
import { assertNoExclusionRule } from "./exclusions";
import { bool, count } from "./sql";

export function categoryStore(db: SqlDriver): CategoryRepository {
  async function listCategories(): Promise<Category[]> {
    const rows = await db.select<{
      id: number;
      kind: Category["kind"];
      parent_id: number | null;
      name: string;
      sort_order: number;
      hidden: number;
      color: string | null;
      icon: string | null;
      budget: number | null;
    }>(
      "SELECT id, kind, parent_id, name, sort_order, hidden, color, icon, budget FROM categories ORDER BY sort_order, id",
    );
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      parentId: r.parent_id,
      name: r.name,
      sortOrder: r.sort_order,
      hidden: r.hidden === 1,
      color: r.color,
      icon: r.icon,
      budget: r.budget,
    }));
  }

  async function listFrequentCategories(): Promise<number[]> {
    const rows = await db.select<{ id: number }>(
      `SELECT category_id AS id FROM transactions WHERE category_id IS NOT NULL
       GROUP BY category_id ORDER BY COUNT(*) DESC, category_id`,
    );
    return rows.map((r) => r.id);
  }

  async function createCategory(input: NewCategory): Promise<number> {
    const name = input.name.trim();
    if (!name) throw new Error("カテゴリ名を入力してください");
    if (input.parentId !== null) {
      const [parent] = await db.select<{ kind: string; parent_id: number | null }>(
        "SELECT kind, parent_id FROM categories WHERE id = ?",
        [input.parentId],
      );
      if (!parent || parent.parent_id !== null || parent.kind !== input.kind) {
        throw new Error("内訳は同じ種類の大カテゴリの下にのみ作成できます");
      }
    }
    const [dup] = await db.select<{ id: number }>(
      "SELECT id FROM categories WHERE kind = ? AND COALESCE(parent_id, 0) = ? AND name = ?",
      [input.kind, input.parentId ?? 0, name],
    );
    if (dup) throw new Error(`「${name}」は既にあります`);
    const [max] = await db.select<{ m: number | null }>("SELECT MAX(sort_order) AS m FROM categories");
    const r = await db.execute(
      "INSERT INTO categories (kind, parent_id, name, sort_order) VALUES (?, ?, ?, ?)",
      [input.kind, input.parentId, name, (max?.m ?? 0) + 1],
    );
    return Number(r.lastInsertId);
  }

  async function updateCategory(id: number, update: CategoryUpdate): Promise<void> {
    if (update.name !== undefined) {
      const name = update.name.trim();
      if (!name) throw new Error("カテゴリ名を入力してください");
      const [dup] = await db.select<{ id: number }>(
        `SELECT o.id FROM categories o JOIN categories me ON me.id = ?
         WHERE o.id <> me.id AND o.kind = me.kind AND COALESCE(o.parent_id, 0) = COALESCE(me.parent_id, 0) AND o.name = ?`,
        [id, name],
      );
      if (dup) throw new Error(`「${name}」は既にあります`);
      await db.execute("UPDATE categories SET name = ? WHERE id = ?", [name, id]);
    }
    if (update.sortOrder !== undefined) {
      await db.execute("UPDATE categories SET sort_order = ? WHERE id = ?", [update.sortOrder, id]);
    }
    if (update.hidden !== undefined) {
      await db.execute("UPDATE categories SET hidden = ? WHERE id = ?", [bool(update.hidden), id]);
    }
    if (update.color !== undefined || update.icon !== undefined) {
      const [cat] = await db.select<{ parent_id: number | null }>(
        "SELECT parent_id FROM categories WHERE id = ?",
        [id],
      );
      if (!cat) throw new Error("カテゴリが見つかりません");
      if (cat.parent_id !== null) throw new Error("色とアイコンは大カテゴリにだけ設定できます");
    }
    if (update.budget !== undefined) {
      if (update.budget !== null) {
        if (!Number.isSafeInteger(update.budget) || update.budget < 1)
          throw new Error("予算は 1 円以上の整数で入力してください");
        const [cat] = await db.select<{ kind: string; parent_id: number | null }>(
          "SELECT kind, parent_id FROM categories WHERE id = ?",
          [id],
        );
        if (cat?.kind !== "expense" || cat.parent_id !== null)
          throw new Error("予算は支出の大カテゴリにだけ設定できます");
      }
      await db.execute("UPDATE categories SET budget = ? WHERE id = ?", [update.budget, id]);
    }
    if (update.color !== undefined) {
      const color = update.color === null ? null : update.color.trim().toLowerCase();
      if (color !== null && !/^#[0-9a-f]{6}$/.test(color))
        throw new Error("色は #rrggbb の形式で指定してください");
      await db.execute("UPDATE categories SET color = ? WHERE id = ?", [color, id]);
    }
    if (update.icon !== undefined) {
      const icon = update.icon === null ? "" : update.icon.trim();
      if ([...icon].length > 8) throw new Error("アイコンは絵文字 1 つ（8 文字まで）にしてください");
      await db.execute("UPDATE categories SET icon = ? WHERE id = ?", [icon === "" ? null : icon, id]);
    }
  }

  async function deleteCategory(id: number, moveToId?: number): Promise<void> {
    const ids = [
      id,
      ...(await db.select<{ id: number }>("SELECT id FROM categories WHERE parent_id = ?", [id])).map(
        (r) => r.id,
      ),
    ];
    await assertNoExclusionRule(db, "category_id", ids);
    const marks = ids.map(() => "?").join(",");
    const used = await count(
      db,
      `SELECT COUNT(*) AS n FROM transactions WHERE category_id IN (${marks})`,
      ids,
    );
    if (used > 0) {
      if (moveToId === undefined) throw new Error("取引が紐づいているため、移動先のカテゴリを選んでください");
      if (ids.includes(moveToId)) throw new Error("削除するカテゴリ自身やその内訳には移動できません");
      await db.execute(`UPDATE transactions SET category_id = ? WHERE category_id IN (${marks})`, [
        moveToId,
        ...ids,
      ]);
    }
    if (moveToId === undefined)
      await db.execute(`DELETE FROM category_rules WHERE category_id IN (${marks})`, ids);
    else
      await db.execute(`UPDATE category_rules SET category_id = ? WHERE category_id IN (${marks})`, [
        moveToId,
        ...ids,
      ]);
    await db.execute(`DELETE FROM categories WHERE parent_id = ?`, [id]);
    await db.execute(`DELETE FROM categories WHERE id = ?`, [id]);
  }

  return { listCategories, listFrequentCategories, createCategory, updateCategory, deleteCategory };
}
