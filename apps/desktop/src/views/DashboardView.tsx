import { budgetStatus } from "@oiko/core";
import { useEffect, useMemo, useState } from "react";
import { categoryStyles, NEUTRAL } from "../categoryStyle";
import { BudgetList } from "../components/BudgetList";
import { Feedback } from "../components/Feedback";
import { ManualEntryForm } from "../components/ManualEntryForm";
import { PieChart, type PieItem } from "../components/PieChart";
import { localDate, monthLabel, yen } from "../format";
import { useRevision } from "../hooks/revision";
import { useData } from "../hooks/useData";
import { useNavigate } from "../navigation";
import { useServices } from "../services";

/** 円グラフに出すカテゴリの数（残りは「ほか N 件」にまとめる。パレット 8 色の内に収める） */
const PIE_TOP = 7;

export function DashboardView() {
  const { repo } = useServices();
  const { revision } = useRevision();
  const navigate = useNavigate();
  const meta = useData(
    async () => ({
      months: await repo.listMonths(),
      categories: await repo.listCategories(),
      balances: await repo.listAccountBalances(),
    }),
    [revision],
  );
  const current = localDate().slice(0, 7);
  const [month, setMonth] = useState(current);
  const months = useMemo(
    () => [...new Set([current, ...(meta.data?.months ?? [])])].sort().reverse(),
    [current, meta.data],
  );
  useEffect(() => {
    if (!months.includes(month)) setMonth(current);
  }, [months, month, current]);
  const summary = useData(() => repo.monthlySummary(month), [month, revision]);
  const s = summary.data;
  const categories = meta.data?.categories ?? [];
  const balances = meta.data?.balances ?? [];
  const registered = balances.filter((b) => b.balance !== null);
  const assets = registered.reduce((a, b) => a + (b.balance ?? 0), 0);

  const budgets = budgetStatus(categories, s?.expenseByCategory ?? []);

  const pieItems: PieItem[] = useMemo(() => {
    const style = categoryStyles(categories);
    const sorted = [...(s?.expenseByCategory ?? [])].sort((a, b) => b.amount - a.amount);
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
  }, [categories, s]);

  return (
    <section>
      <div className="toolbar">
        <h1 className="grow">ダッシュボード</h1>
        <select value={month} onChange={(e) => setMonth(e.target.value)} data-testid="dashboard-month">
          {months.map((m) => (
            <option key={m} value={m}>
              {monthLabel(m)}
            </option>
          ))}
        </select>
      </div>

      <Feedback loadError={meta.error ?? summary.error} />

      <div className="totals" data-month={s?.month}>
        <div className="total income">
          <span>収入</span>
          <strong data-testid="dashboard-income">{yen(s?.income ?? 0)}</strong>
        </div>
        <div className="total expense">
          <span>支出</span>
          <strong data-testid="dashboard-expense">{yen(s?.expense ?? 0)}</strong>
        </div>
        <div className={(s?.balance ?? 0) >= 0 ? "total plus" : "total minus"}>
          <span>収支</span>
          <strong data-testid="dashboard-balance">{yen(s?.balance ?? 0)}</strong>
        </div>
        <div className="total assets">
          <span>総資産</span>
          <strong data-testid="dashboard-assets">{registered.length > 0 ? yen(assets) : "—"}</strong>
        </div>
      </div>

      <div className="dashboard-grid">
        <div className="card">
          <h2>{monthLabel(month)}の支出</h2>
          {pieItems.length === 0 ? (
            <p className="muted">支出はありません。</p>
          ) : (
            <PieChart items={pieItems} title={`${monthLabel(month)}のカテゴリ別の支出`} />
          )}
        </div>

        <div className="card">
          <div className="toolbar">
            <h2 className="grow">{monthLabel(month)}の予算</h2>
            <button type="button" className="link" onClick={() => navigate("categories")}>
              予算を決める
            </button>
          </div>
          {budgets.length === 0 ? (
            <p className="muted">「カテゴリ」で月の予算を決めると、ここに使った額と残りが表示されます。</p>
          ) : (
            <BudgetList items={budgets} />
          )}
        </div>

        <div className="card">
          <h2>取引を書き込む</h2>
          <ManualEntryForm categories={categories} accounts={balances.map((b) => b.name)} />
        </div>

        <div className="card">
          <div className="toolbar">
            <h2 className="grow">総資産</h2>
            <button type="button" className="link" onClick={() => navigate("accounts")}>
              口座の残高を登録
            </button>
          </div>
          {registered.length === 0 ? (
            <p className="muted">口座の残高を登録すると、ここに総資産と口座ごとの残高が表示されます。</p>
          ) : (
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
          )}
        </div>
      </div>
    </section>
  );
}
