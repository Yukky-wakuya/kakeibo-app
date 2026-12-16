import type { Category, CategoryKind } from "@oiko/core";
import { useState } from "react";
import { errorMessage } from "../format";
import { useRevision } from "../revision";
import { useServices } from "../services";
import { useData } from "../useData";
import { CategorySelect } from "./TransactionsView";

function CategoryItem({
  cat,
  siblings,
  all,
  run,
}: {
  cat: Category;
  siblings: Category[];
  all: Category[];
  run: (f: () => Promise<unknown>) => Promise<void>;
}) {
  const { repo } = useServices();
  const [name, setName] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [moveTo, setMoveTo] = useState<number | null>(null);
  const idx = siblings.findIndex((s) => s.id === cat.id);
  const swap = (delta: number) => {
    const other = siblings[idx + delta];
    if (!other) return;
    void run(async () => {
      await repo.updateCategory(cat.id, { sortOrder: other.sortOrder });
      await repo.updateCategory(other.id, { sortOrder: cat.sortOrder });
    });
  };

  return (
    <div className={cat.hidden ? "cat hidden" : "cat"}>
      {name !== null ? (
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => repo.updateCategory(cat.id, { name })).then(() => setName(null));
          }}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit">保存</button>
          <button type="button" onClick={() => setName(null)}>
            取消
          </button>
        </form>
      ) : (
        <>
          <span className="grow">{cat.name}</span>
          <button type="button" onClick={() => swap(-1)} disabled={idx <= 0}>
            ↑
          </button>
          <button type="button" onClick={() => swap(1)} disabled={idx >= siblings.length - 1}>
            ↓
          </button>
          <button type="button" onClick={() => setName(cat.name)}>
            名前変更
          </button>
          <button
            type="button"
            onClick={() => void run(() => repo.updateCategory(cat.id, { hidden: !cat.hidden }))}
          >
            {cat.hidden ? "表示" : "非表示"}
          </button>
          <button type="button" className="danger" onClick={() => setDeleting(!deleting)}>
            削除
          </button>
        </>
      )}
      {deleting && (
        <div className="delete-box">
          <span>紐づく取引の移動先:</span>
          <CategorySelect
            categories={all.filter((c) => c.id !== cat.id && c.parentId !== cat.id)}
            kind={cat.kind}
            value={moveTo}
            onChange={setMoveTo}
            noneLabel="（取引がなければ不要）"
          />
          <button
            type="button"
            className="danger"
            onClick={() =>
              void run(() => repo.deleteCategory(cat.id, moveTo ?? undefined)).then(() => setDeleting(false))
            }
          >
            削除する
          </button>
        </div>
      )}
    </div>
  );
}

function AddForm({ placeholder, onAdd }: { placeholder: string; onAdd: (name: string) => Promise<void> }) {
  const [name, setName] = useState("");
  return (
    <form
      className="inline add"
      onSubmit={(e) => {
        e.preventDefault();
        void onAdd(name).then(() => setName(""));
      }}
    >
      <input placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} />
      <button type="submit" disabled={!name.trim()}>
        追加
      </button>
    </form>
  );
}

export function CategoriesView() {
  const { repo } = useServices();
  const { revision, bump } = useRevision();
  const cats = useData(() => repo.listCategories(), [revision]);
  const [error, setError] = useState<string | null>(null);
  const run = async (f: () => Promise<unknown>) => {
    try {
      setError(null);
      await f();
      bump();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const all = cats.data ?? [];

  const tree = (kind: CategoryKind) => {
    const tops = all.filter((c) => c.kind === kind && c.parentId === null);
    return (
      <div className="card">
        <h2>{kind === "expense" ? "支出のカテゴリ" : "収入のカテゴリ"}</h2>
        {tops.map((t) => {
          const subs = all.filter((c) => c.parentId === t.id);
          return (
            <div key={t.id} className="cat-group">
              <CategoryItem cat={t} siblings={tops} all={all} run={run} />
              <div className="subs">
                {subs.map((s) => (
                  <CategoryItem key={s.id} cat={s} siblings={subs} all={all} run={run} />
                ))}
                <AddForm
                  placeholder={`「${t.name}」に内訳を追加`}
                  onAdd={(name) => run(() => repo.createCategory({ kind, parentId: t.id, name }))}
                />
              </div>
            </div>
          );
        })}
        <AddForm
          placeholder="大カテゴリを追加"
          onAdd={(name) => run(() => repo.createCategory({ kind, parentId: null, name }))}
        />
      </div>
    );
  };

  return (
    <section>
      <h1>カテゴリ</h1>
      {error && <p className="error">{error}</p>}
      <div className="grid two">
        {tree("expense")}
        {tree("income")}
      </div>
    </section>
  );
}
