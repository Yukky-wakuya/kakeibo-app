import { type AmountByKey, addDays, budgetStatus, type Category } from "@oiko/core";
import { useEffect, useMemo, useState } from "react";
import { categoryStyles, NEUTRAL } from "../categoryStyle";
import { type BudgetItem, BudgetList } from "../components/BudgetList";
import { Feedback } from "../components/Feedback";
import { ManualEntryForm } from "../components/ManualEntryForm";
import { type PanelDefinition, PanelGrid } from "../components/PanelGrid";
import { PieChart, type PieItem } from "../components/PieChart";
import { localDate, monthLabel, yen } from "../format";
import { useRevision } from "../hooks/revision";
import { useAction } from "../hooks/useAction";
import { useData } from "../hooks/useData";
import { useNavigate } from "../navigation";
import { type PanelBox, restoreLayout } from "../panelLayout";
import { useServices } from "../services";

/** 円グラフに出すカテゴリの数（残りは「ほか N 件」にまとめる。パレット 8 色の内に収める） */
const PIE_TOP = 7;

const LAYOUT = "dashboard.layout";
const DEFAULT_LAYOUT: readonly PanelBox[] = [
  { id: "totals", x: 0, y: 0, w: 12, h: 4 },
  { id: "pie", x: 0, y: 4, w: 7, h: 9 },
  { id: "budget", x: 7, y: 4, w: 5, h: 9 },
  { id: "entry", x: 0, y: 13, w: 7, h: 11 },
  { id: "assets", x: 7, y: 13, w: 5, h: 11 },
];

/** 取引の内訳の表。入る行数だけ出す */
function DetailTable({ items, rows }: { items: AmountByKey[]; rows: number }) {
  const sorted = [...items].sort((a, b) => b.amount - a.amount).slice(0, rows);
  return (
    <div data-testid="pie-details">
      <h3>金額の大きい内訳</h3>
      <table className="breakdown">
        <tbody>
          {sorted.map((i) => (
            <tr key={`${i.id}-${i.key}`}>
              <th>{i.key}</th>
              <td className="amount">{yen(i.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** カテゴリ別の支出を、上位とそれ以外にまとめる */
function pieItemsOf(categories: Category[], spending: AmountByKey[]): PieItem[] {
  const style = categoryStyles(categories);
  const sorted = [...spending].sort((a, b) => b.amount - a.amount);
  const head = sorted.slice(0, PIE_TOP).map((x) => {
    const st = style(x.id);
    return { key: String(x.id), label: x.key, icon: st.icon, color: st.color, value: x.amount };
  });
  const rest = sorted.slice(PIE_TOP);
  if (rest.length === 0) return head;
  return [
    ...head,
    {
      key: "rest",
      label: `ほか ${rest.length} 件`,
      icon: null,
      color: NEUTRAL,
      value: rest.reduce((a, x) => a + x.amount, 0),
    },
  ];
}

export function DashboardView() {
  const { repo } = useServices();
  const { revision } = useRevision();
  const navigate = useNavigate();
  const { result, run } = useAction();
  const meta = useData(
    async () => ({
      months: await repo.listMonths(),
      categories: await repo.listCategories(),
      frequent: await repo.listFrequentCategories(),
      balances: await repo.listAccountBalances(),
    }),
    [revision],
  );
  const [layout, setLayout] = useState<PanelBox[] | null>(null);
  useEffect(() => {
    repo.getSetting(LAYOUT).then(
      (saved) => setLayout(restoreLayout(saved, DEFAULT_LAYOUT)),
      () => setLayout([...DEFAULT_LAYOUT]),
    );
  }, [repo]);
  const changeLayout = (next: PanelBox[]) => {
    setLayout(next);
    void run(() => repo.setSetting(LAYOUT, JSON.stringify(next)));
  };

  const current = localDate().slice(0, 7);
  const [month, setMonth] = useState(current);
  const months = useMemo(
    () => [...new Set([current, ...(meta.data?.months ?? [])])].sort().reverse(),
    [current, meta.data],
  );
  useEffect(() => {
    if (!months.includes(month)) setMonth(current);
  }, [months, month, current]);
  const summary = useData(
    async () => ({
      now: await repo.monthlySummary(month),
      previous: await repo.monthlySummary(addDays(`${month}-01`, -1).slice(0, 7)),
    }),
    [month, revision],
  );
  const s = summary.data?.now;
  const previous = summary.data?.previous;
  const categories = meta.data?.categories ?? [];
  const balances = meta.data?.balances ?? [];
  const registered = balances.filter((b) => b.balance !== null);
  const assets = registered.reduce((a, b) => a + (b.balance ?? 0), 0);

  const budgets: BudgetItem[] = useMemo(() => {
    const style = categoryStyles(categories);
    return budgetStatus(categories, s?.expenseByCategory ?? []).map((b) => ({
      ...b,
      icon: style(b.categoryId).icon,
      details: (s?.expenseBySubcategory ?? []).flatMap((d) => {
        const c = categories.find((x) => x.id === d.id);
        if (c?.id === b.categoryId) return [{ ...d, name: "（内訳なし）" }];
        return c?.parentId === b.categoryId ? [{ ...d, name: c.name }] : [];
      }),
    }));
  }, [categories, s]);
  const pieItems = useMemo(() => pieItemsOf(categories, s?.expenseByCategory ?? []), [categories, s]);

  const totals = [
    { id: "expense", label: "支出", value: s?.expense ?? 0, previous: previous?.expense, tone: "expense" },
    { id: "income", label: "収入", value: s?.income ?? 0, previous: previous?.income, tone: "income" },
    {
      id: "balance",
      label: "収支",
      value: s?.balance ?? 0,
      previous: previous?.balance,
      tone: (s?.balance ?? 0) >= 0 ? "plus" : "minus",
    },
    { id: "assets", label: "総資産", value: registered.length > 0 ? assets : null, tone: "assets" },
  ];

  const panels: PanelDefinition[] = [
    {
      id: "totals",
      title: `${monthLabel(month)}のまとめ`,
      render: ({ width, height }) => {
        // 入る数だけ、支出 → 収入 → 収支 → 総資産 の順に出す。高さがあれば前の月も添える
        const columns = Math.max(1, Math.min(4, Math.floor(width / 150)));
        const rows = Math.max(1, Math.floor((height + 8) / 76));
        const shown = totals.slice(0, columns * rows);
        const roomy = height / Math.ceil(shown.length / columns) >= 92;
        return (
          <div
            className="totals in-panel"
            data-month={s?.month}
            style={{ gridTemplateColumns: `repeat(${Math.min(columns, shown.length)}, 1fr)` }}
          >
            {shown.map((t) => (
              <div key={t.id} className={`total ${t.tone}`}>
                <span>{t.label}</span>
                <strong data-testid={`dashboard-${t.id}`}>{t.value === null ? "—" : yen(t.value)}</strong>
                {roomy && t.previous !== undefined && <span>前の月 {yen(t.previous)}</span>}
              </div>
            ))}
          </div>
        );
      },
    },
    {
      id: "pie",
      title: `${monthLabel(month)}の支出`,
      render: ({ width, height }) => {
        if (pieItems.length === 0) return <p className="muted">支出はありません。</p>;
        // 小さければ円だけ、大きければ金額の大きい内訳も出す
        const beside = width >= 470;
        const legend = beside || height >= 380;
        const chartHeight = beside ? 300 : 500;
        const rows = Math.floor((height - chartHeight - 30) / 27);
        return (
          <>
            <PieChart items={pieItems} title={`${monthLabel(month)}のカテゴリ別の支出`} legend={legend} />
            {legend && rows >= 3 && <DetailTable items={s?.expenseBySubcategory ?? []} rows={rows} />}
          </>
        );
      },
    },
    {
      id: "budget",
      title: `${monthLabel(month)}の予算`,
      actions: (
        <button type="button" className="link" onClick={() => navigate("categories")}>
          予算を決める
        </button>
      ),
      render: ({ width, height }) =>
        budgets.length === 0 ? (
          <p className="muted">「カテゴリ」で月の予算を決めると、ここに使った額と残りが表示されます。</p>
        ) : (
          <BudgetList
            items={budgets}
            compact={width < 240 || budgets.length * 66 > height}
            onEdit={(categoryId) => navigate("transactions", { month, categoryId })}
          />
        ),
    },
    {
      id: "entry",
      title: "取引を書き込む",
      render: ({ height }) => (
        <ManualEntryForm
          categories={categories}
          frequent={meta.data?.frequent ?? []}
          accounts={balances.map((b) => b.name)}
          compact={height < 360}
        />
      ),
    },
    {
      id: "assets",
      title: "総資産",
      actions: (
        <button type="button" className="link" onClick={() => navigate("accounts")}>
          残高を登録
        </button>
      ),
      render: ({ height }) => {
        if (registered.length === 0)
          return (
            <p className="muted">口座の残高を登録すると、ここに総資産と口座ごとの残高が表示されます。</p>
          );
        if (height < 90) return <strong className="assets-total">{yen(assets)}</strong>;
        return (
          <table className="breakdown" data-testid="dashboard-accounts">
            <tbody>
              {registered.map((b) => (
                <tr key={b.accountId}>
                  <th>{b.name}</th>
                  <td className={`amount ${(b.balance ?? 0) < 0 ? "minus" : ""}`}>{yen(b.balance ?? 0)}</td>
                </tr>
              ))}
              <tr className="sum">
                <th>合計</th>
                <td className="amount">{yen(assets)}</td>
              </tr>
            </tbody>
          </table>
        );
      },
    },
  ];

  return (
    <section>
      <div className="toolbar">
        <h1 className="grow">ダッシュボード</h1>
        <button
          type="button"
          className="link"
          onClick={() => changeLayout([...DEFAULT_LAYOUT])}
          data-testid="layout-reset"
        >
          配置を最初に戻す
        </button>
        <select value={month} onChange={(e) => setMonth(e.target.value)} data-testid="dashboard-month">
          {months.map((m) => (
            <option key={m} value={m}>
              {monthLabel(m)}
            </option>
          ))}
        </select>
      </div>
      <Feedback result={result} loadError={meta.error ?? summary.error} />
      {layout && <PanelGrid panels={panels} layout={layout} onChange={changeLayout} />}
    </section>
  );
}
