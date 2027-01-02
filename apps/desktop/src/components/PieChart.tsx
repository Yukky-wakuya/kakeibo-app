import { useState } from "react";
import { yen } from "../format";

export interface PieItem {
  key: string;
  label: string;
  icon: string | null;
  color: string;
  value: number;
}

const percent = (v: number, total: number) => (total > 0 ? `${Math.round((v / total) * 100)}%` : "");

/** 点 (cx, cy) から角度 a（12 時から時計回り、ラジアン）の位置 */
const at = (r: number, a: number) => [100 + r * Math.sin(a), 100 - r * Math.cos(a)] as const;

/** ドーナツの扇（外径 R・内径 r） */
function arc(a0: number, a1: number, R: number, r: number): string {
  // 1 つだけの扇は円を 2 つの半円で描く（始点と終点が重なるため）
  if (a1 - a0 >= Math.PI * 2 - 1e-6) {
    return `${arc(0, Math.PI, R, r)} ${arc(Math.PI, Math.PI * 2, R, r)}`;
  }
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = at(R, a0);
  const [x1, y1] = at(R, a1);
  const [x2, y2] = at(r, a1);
  const [x3, y3] = at(r, a0);
  return `M${x0},${y0} A${R},${R} 0 ${large} 1 ${x1},${y1} L${x2},${y2} A${r},${r} 0 ${large} 0 ${x3},${y3} Z`;
}

/**
 * カテゴリ別の支出のドーナツ。扇の間に面の色で 2px の隙間を入れ、凡例（アイコン・名前・金額・割合）を横に並べる。
 * 扇にカーソルかフォーカスで詳細を出し、「表で見る」で同じ値を表にする。
 */
export function PieChart({
  items,
  title,
  legend = true,
}: {
  items: PieItem[];
  title: string;
  /** 凡例と表の切り替えを出すか（狭い場所では円だけにする） */
  legend?: boolean;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const slices = items.filter((i) => i.value > 0);
  const total = slices.reduce((s, i) => s + i.value, 0);
  const sum = items.reduce((s, i) => s + i.value, 0);
  let acc = 0;
  const arcs = slices.map((i) => {
    const a0 = (acc / total) * Math.PI * 2;
    acc += i.value;
    return { item: i, a0, a1: (acc / total) * Math.PI * 2 };
  });
  const active = slices.find((s) => s.key === hover);

  return (
    <div className="chart pie" data-testid="pie-chart">
      {legend && (
        <div className="chart-head">
          <span />
          <button type="button" className="link" onClick={() => setTable(!table)}>
            {table ? "グラフで見る" : "表で見る"}
          </button>
        </div>
      )}
      {table && legend ? (
        <table className="breakdown chart-table" data-testid="pie-table">
          <tbody>
            {items.map((i) => (
              <tr key={i.key}>
                <th>
                  {i.icon && <span className="cat-icon">{i.icon}</span>}
                  {i.label}
                </th>
                <td className="amount">{yen(i.value)}</td>
                <td className="amount">{percent(i.value, sum)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="pie-body">
          <div className="pie-figure">
            <svg viewBox="0 0 200 200" role="img" aria-label={title}>
              {arcs.map(({ item, a0, a1 }) => (
                // biome-ignore lint/a11y/useSemanticElements: SVG の中には button を置けないため path に役割を付ける
                <path
                  key={item.key}
                  d={arc(a0, a1, 96, 60)}
                  fill={item.color}
                  className={`slice${hover === item.key ? " active" : ""}${arcs.length === 1 ? " whole" : ""}`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${item.label} ${yen(item.value)}（${percent(item.value, sum)}）`}
                  onPointerEnter={() => setHover(item.key)}
                  onPointerLeave={() => setHover(null)}
                  onFocus={() => setHover(item.key)}
                  onBlur={() => setHover(null)}
                />
              ))}
            </svg>
            <div className="pie-center" aria-live="polite">
              {active ? (
                <>
                  <span>
                    {active.icon} {active.label}
                  </span>
                  <strong>{yen(active.value)}</strong>
                  <span>{percent(active.value, sum)}</span>
                </>
              ) : (
                <>
                  <span>合計</span>
                  <strong>{yen(sum)}</strong>
                </>
              )}
            </div>
          </div>
          {legend && (
            <ul className="pie-legend">
              {items.map((i) => (
                <li
                  key={i.key}
                  className={hover === i.key ? "active" : ""}
                  onPointerEnter={() => setHover(i.key)}
                  onPointerLeave={() => setHover(null)}
                >
                  <i style={{ background: i.color }} />
                  <span className="cat-icon">{i.icon ?? ""}</span>
                  <span className="grow">{i.label}</span>
                  <strong>{yen(i.value)}</strong>
                  <span className="ratio">{percent(i.value, sum)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
