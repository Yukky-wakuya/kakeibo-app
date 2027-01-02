import { type Category, type CategoryKind, monthPeriod, parseYen } from "@oiko/core";
import { useEffect, useMemo, useState } from "react";
import { type CategoryStyle, categoryStyles, ICON_CHOICES } from "../categoryStyle";
import { CategorySelect } from "../components/CategorySelect";
import { Feedback } from "../components/Feedback";
import { localDate } from "../format";
import { useRevision } from "../hooks/revision";
import { type Run, useAction } from "../hooks/useAction";
import { useData } from "../hooks/useData";
import { useServices } from "../services";

/** 大カテゴリの色とアイコンの編集 */
function StyleEditor({
  cat,
  current,
  run,
  onClose,
}: {
  cat: Category;
  current: CategoryStyle;
  run: Run;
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
            void run(() => repo.updateCategory(cat.id, { color, icon: icon || null })).then(
              (ok) => ok && onClose(),
            )
          }
        >
          保存
        </button>
        <button
          type="button"
          onClick={() =>
            void run(() => repo.updateCategory(cat.id, { color: null, icon: null })).then(
              (ok) => ok && onClose(),
            )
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
function BudgetInput({ cat, run }: { cat: Category; run: Run }) {
  const { repo } = useServices();
  const saved = cat.budget === null ? "" : cat.budget.toLocaleString("ja-JP");
  const [text, setText] = useState(saved);
  useEffect(() => setText(saved), [saved]);
  const save = () => {
    const budget = parseYen(text);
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
  run: Run;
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
            void run(() => repo.updateCategory(cat.id, { name })).then((ok) => ok && setName(null));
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
              void run(() => repo.deleteCategory(cat.id, moveTo ?? undefined)).then(
                (ok) => ok && setDeleting(false),
              )
            }
          >
            削除する
          </button>
        </div>
      )}
    </div>
  );
}

function AddForm({ placeholder, onAdd }: { placeholder: string; onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState("");
  return (
    <form
      className="inline add"
      onSubmit={(e) => {
        e.preventDefault();
        void onAdd(name).then((ok) => ok && setName(""));
      }}
    >
      <input placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} />
      <button type="submit" disabled={!name.trim()}>
        追加
      </button>
    </form>
  );
}

const amount = (n: number) => n.toLocaleString("ja-JP");

export function CategoriesView() {
  const { repo } = useServices();
  const { revision } = useRevision();
  const { result, run } = useAction();
  const cats = useData(() => repo.listCategories(), [revision]);
  const income = useData(async () => {
    const { from, to } = monthPeriod(localDate().slice(0, 7));
    return (await repo.periodSummary(from, to)).income;
  }, [revision]);
  const all = useMemo(() => cats.data ?? [], [cats.data]);
  const style = useMemo(() => categoryStyles(all), [all]);

  const tree = (kind: CategoryKind) => {
    const tops = all.filter((c) => c.kind === kind && c.parentId === null);
    return (
      <div className="card">
        {kind === "expense" ? (
          <>
            <h2 data-testid="budget-total">
              予算：{amount(tops.reduce((a, t) => a + (t.budget ?? 0), 0))}円
            </h2>
            <p className="hint">支出のカテゴリに設定した、月の予算の合計です（毎月同じ額）。</p>
          </>
        ) : (
          <>
            <h2 data-testid="income-total">
              収入：{income.data === undefined ? "—" : amount(income.data)}円
            </h2>
            <p className="hint">今月の収入の合計です。</p>
          </>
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
      <Feedback result={result} loadError={cats.error ?? income.error} />
      <div className="grid two">
        {tree("expense")}
        {tree("income")}
      </div>
    </section>
  );
}
