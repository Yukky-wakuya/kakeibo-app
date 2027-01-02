import type { AmountByKey } from "@oiko/core";
import { useEffect, useState } from "react";
import { Feedback } from "../components/Feedback";
import { monthLabel, yen } from "../format";
import { useRevision } from "../hooks/revision";
import { useData } from "../hooks/useData";
import { useNavigate } from "../navigation";
import { useServices } from "../services";

function Breakdown({
  title,
  items,
  total,
  onEdit,
}: {
  title: string;
  items: AmountByKey[];
  total: number;
  onEdit: (categoryId: number | "none") => void;
}) {
  const max = Math.max(1, ...items.map((i) => Math.abs(i.amount)));
  return (
    <div className="card">
      <h2>{title}</h2>
      {items.length === 0 ? (
        <p className="muted">支出はありません</p>
      ) : (
        <table className="breakdown">
          <tbody>
            {items.map((i) => (
              <tr key={`${i.id}-${i.key}`}>
                <th>{i.key}</th>
                <td className="bar">
                  <span style={{ width: `${(Math.max(0, i.amount) / max) * 100}%` }} />
                </td>
                <td className="amount">{yen(i.amount)}</td>
                <td className="ratio">{total > 0 ? `${Math.round((i.amount / total) * 100)}%` : ""}</td>
                <td>
                  <button
                    type="button"
                    className="link"
                    title={`「${i.key}」の取引を取引一覧で直す`}
                    onClick={() => onEdit(i.id ?? "none")}
                    data-testid="summary-edit"
                  >
                    修正
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function SummaryView() {
  const { repo } = useServices();
  const { revision } = useRevision();
  const months = useData(() => repo.listMonths(), [revision]);
  const [month, setMonth] = useState("");
  useEffect(() => {
    if (!month && months.data?.[0]) setMonth(months.data[0]);
  }, [month, months.data]);
  const summary = useData(async () => (month ? repo.monthlySummary(month) : undefined), [month, revision]);
  const s = summary.data;
  const navigate = useNavigate();
  const edit = (categoryId: number | "none") => navigate("transactions", { month, categoryId });

  return (
    <section>
      <h1>月次集計</h1>
      <div className="filters">
        <select value={month} onChange={(e) => setMonth(e.target.value)} data-testid="summary-month">
          {months.data?.map((m) => (
            <option key={m} value={m}>
              {monthLabel(m)}
            </option>
          ))}
        </select>
        <span className="hint">「集計に含めない」取引・振替・残高調整は除外しています</span>
      </div>
      <Feedback loadError={months.error ?? summary.error} />
      {!s ? (
        <p className="empty">取引がありません。</p>
      ) : (
        <>
          <div className="totals">
            <div className="total income">
              <span>収入</span>
              <strong data-testid="summary-income">{yen(s.income)}</strong>
            </div>
            <div className="total expense">
              <span>支出</span>
              <strong data-testid="summary-expense">{yen(s.expense)}</strong>
            </div>
            <div className={s.balance >= 0 ? "total plus" : "total minus"}>
              <span>収支</span>
              <strong>{yen(s.balance)}</strong>
            </div>
          </div>
          <div className="grid">
            <Breakdown title="カテゴリ別" items={s.expenseByCategory} total={s.expense} onEdit={edit} />
            <Breakdown title="内訳別" items={s.expenseBySubcategory} total={s.expense} onEdit={edit} />
          </div>
        </>
      )}
    </section>
  );
}
