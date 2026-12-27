import { useState } from "react";
import { yen } from "../format";

export interface BarItem {
  label: string;
  value: number;
  color: string;
  icon: string | null;
}

/** 横棒の一覧（棒の色はカテゴリの色。名前・アイコン・値を文字で添える） */
export function BarList({ items }: { items: BarItem[] }) {
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...items.map((i) => i.value));
  const total = items.reduce((s, i) => s + i.value, 0);
  return (
    <div className="chart">
      <div className="chart-head">
        <span />
        <button type="button" className="link" onClick={() => setTable(!table)}>
          {table ? "グラフで見る" : "表で見る"}
        </button>
      </div>
      {table ? (
        <table className="breakdown chart-table">
          <tbody>
            {items.map((i) => (
              <tr key={i.label}>
                <th>
                  {i.icon && <span className="cat-icon">{i.icon}</span>}
                  {i.label}
                </th>
                <td className="amount">{yen(i.value)}</td>
                <td className="amount">{total ? `${Math.round((i.value / total) * 100)}%` : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="barlist">
          {items.map((i) => (
            <div
              key={i.label}
              className="barlist-row"
              title={`${i.label}: ${yen(i.value)}（${total ? Math.round((i.value / total) * 100) : 0}%）`}
            >
              <span className="barlist-label">
                <span className="cat-icon">{i.icon ?? ""}</span>
                {i.label}
              </span>
              <span className="barlist-track">
                <span
                  className="barlist-bar"
                  style={{ width: `${(Math.max(0, i.value) / max) * 100}%`, background: i.color }}
                />
                <span className="barlist-value">{yen(i.value)}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
