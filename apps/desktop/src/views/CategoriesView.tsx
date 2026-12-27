import type { Category, CategoryKind } from "@oiko/core";
import { useEffect, useMemo, useState } from "react";
import { type CategoryStyle, categoryStyles, ICON_CHOICES } from "../categoryStyle";
import { errorMessage, parseAmount, yen } from "../format";
import { useRevision } from "../revision";
import { useServices } from "../services";
import { useData } from "../useData";
import { CategorySelect } from "./TransactionsView";

/** 大カテゴリの色とアイコンの編集 */
function StyleEditor({
  cat,
  current,
  run,
  onClose,
}: {
  cat: Category;
  current: CategoryStyle;
  run: (f: () => Promise<unknown>) => Promise<void>;
  onClose: () => void;
}) {
  const { repo } = useServices();
  const [color, setColor] = useState(current.color);
  const [icon, setIcon] = useState(current.icon ?? "");
  return (
    <div className="style-box" data-testid="style-editor">
      <div className="style-row">
        <span>色</span>
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          data-testid="style-color"
        />
        <span className="cat-icon big" style={{ borderColor: color }}>
          {icon}
        </span>
        <span>アイコン</span>
        <input
          className="emoji-input"
          value={icon}
          onChange={(e) => setIcon(e.target.value)}
          placeholder="絵文字"
          data-testid="style-icon"
        />
      </div>
      <div className="emoji-grid">
        {ICON_CHOICES.map((e) => (
          <button key={e} type="button" className={e === icon ? "active" : ""} onClick={() => setIcon(e)}>
            {e}
          </button>
        ))}
      </div>
      <div className="style-row">
        <button
          type="button"
          className="primary"
          data-testid="style-save"
          onClick={() =>
            void run(() => repo.updateCategory(cat.id, { color, icon: icon || null })).then(onClose)
          }
        >
          保存
        </button>
        <button
          type="button"
          onClick={() =>
            void run(() => repo.updateCategory(cat.id, { color: null, icon: null })).then(onClose)
          }
        >
          既定に戻す
        </button>
        <button type="button" onClick={onClose}>
          取消
        </button>
      </div>
    </div>
  );
}

/** 大カテゴリの月の予算。欄を離れるか Enter で保存し、空にすると予算なしになる */
function BudgetInput({ cat, run }: { cat: Category; run: (f: () => Promise<unknown>) => Promise<void> }) {
  const { repo } = useServices();
  const saved = cat.budget === null ? "" : cat.budget.toLocaleString("ja-JP");
  const [text, setText] = useState(saved);
  useEffect(() => setText(saved), [saved]);
  const save = () => {
    const budget = text.trim() === "" ? null : parseAmount(text);
    if (budget === cat.budget) setText(saved);
    else void run(() => repo.updateCategory(cat.id, { budget }));
  };
  return (
    <label className="budget-input">
      予算
      <input
        inputMode="numeric"
        placeholder="なし"
        value={text}
        aria-label={`${cat.name}の月の予算（円）`}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setText(saved);
        }}
        data-testid="budget-input"
      />
      円
    </label>
  );
}

function CategoryItem({
  cat,
  siblings,
  all,
  style,
  run,
}: {
  cat: Category;
  siblings: Category[];
  all: Category[];
  style: (id: number | null) => CategoryStyle;
  run: (f: () => Promise<unknown>) => Promise<void>;
}) {
  const { repo } = useServices();
  const [name, setName] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [moveTo, setMoveTo] = useState<number | null>(null);
  const [styling, setStyling] = useState(false);
  const isTop = cat.parentId === null;
  const st = style(cat.id);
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
          {isTop && (
            <button
              type="button"
              className="swatch"
              title="色とアイコンを変える"
              onClick={() => setStyling(!styling)}
              data-testid="style-button"
            >
              <i style={{ background: st.color }} />
              <span className="cat-icon">{st.icon ?? ""}</span>
            </button>
          )}
          <span className="grow">{cat.name}</span>
          {isTop && cat.kind === "expense" && <BudgetInput cat={cat} run={run} />}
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
      {styling && <StyleEditor cat={cat} current={st} run={run} onClose={() => setStyling(false)} />}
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
  const all = useMemo(() => cats.data ?? [], [cats.data]);
  const style = useMemo(() => categoryStyles(all), [all]);

  const tree = (kind: CategoryKind) => {
    const tops = all.filter((c) => c.kind === kind && c.parentId === null);
    return (
      <div className="card">
        <h2>{kind === "expense" ? "支出のカテゴリ" : "収入のカテゴリ"}</h2>
        {kind === "expense" && (
          <p className="hint" data-testid="budget-total">
            月の予算の合計: {yen(tops.reduce((a, t) => a + (t.budget ?? 0), 0))}
            （毎月同じ額です。内訳の支出も大カテゴリの予算に数えます）
          </p>
        )}
        {tops.map((t) => {
          const subs = all.filter((c) => c.parentId === t.id);
          return (
            <div key={t.id} className="cat-group">
              <CategoryItem cat={t} siblings={tops} all={all} style={style} run={run} />
              <div className="subs">
                {subs.map((s) => (
                  <CategoryItem key={s.id} cat={s} siblings={subs} all={all} style={style} run={run} />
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
