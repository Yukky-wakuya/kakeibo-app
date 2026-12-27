import { useState } from "react";
import { monthLabel, yen } from "../format";

const shortMonth = (m: string) => `${Number(m.slice(5))}月`;
const compactYen = (n: number) =>
  Math.abs(n) >= 10000 ? `${(n / 10000).toLocaleString("ja-JP", { maximumFractionDigits: 1 })}万` : `${n}`;

/** 0 から始まるきりのよい目盛り */
function ticks(max: number): number[] {
  if (max <= 0) return [0];
  const rough = max / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 5, 10].find((m) => m * pow >= rough) ?? 10) * pow;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(v);
  if ((out.at(-1) ?? 0) < max) out.push((out.at(-1) ?? 0) + step);
  return out;
}

interface Series {
  name: string;
  color: string;
  values: number[];
}

function Legend({ series }: { series: Series[] }) {
  return (
    <div className="legend">
      {series.map((s) => (
        <span key={s.name}>
          <i style={{ background: s.color }} />
          {s.name}
        </span>
      ))}
    </div>
  );
}

function DataTable({ categories, series }: { categories: string[]; series: Series[] }) {
  return (
    <table className="breakdown chart-table">
      <thead>
        <tr>
          <th />
          {series.map((s) => (
            <th key={s.name} className="amount">
              {s.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {categories.map((c, i) => (
          <tr key={c}>
            <th>{monthLabel(c)}</th>
            {series.map((s) => (
              <td key={s.name} className="amount">
                {yen(s.values[i] ?? 0)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 月ごとの縦棒（並べる／積み上げる）。月ごとに当たり判定を持ち、ツールチップに全系列を出す */
export function ColumnChart(props: {
  categories: string[];
  series: Series[];
  stacked?: boolean;
  /** ツールチップの最後に足す行（収支など） */
  extra?: (index: number) => { label: string; value: number } | null;
  testId: string;
}) {
  const { categories, series, stacked = false } = props;
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const W = 960;
  const H = 260;
  const pad = { top: 12, right: 12, bottom: 28, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const pos = (v: number) => Math.max(0, v);
  const max = Math.max(
    0,
    ...categories.map((_, i) =>
      stacked
        ? series.reduce((s, x) => s + pos(x.values[i] ?? 0), 0)
        : Math.max(...series.map((x) => pos(x.values[i] ?? 0))),
    ),
  );
  const ys = ticks(max);
  const top = ys.at(-1) || 1;
  const y = (v: number) => pad.top + plotH - (v / top) * plotH;
  const band = plotW / Math.max(1, categories.length);
  const barW = Math.min(24, (band * 0.7) / (stacked ? 1 : series.length));
  const GAP = 2;

  /** 上端だけ 4px 角丸の棒 */
  const bar = (x: number, y0: number, y1: number, roundTop: boolean) => {
    const h = y0 - y1;
    if (h <= 0) return "";
    const r = roundTop ? Math.min(4, h, barW / 2) : 0;
    return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + barW - r} Q${x + barW},${y1} ${x + barW},${y1 + r} V${y0} Z`;
  };

  return (
    <div className="chart" data-testid={props.testId}>
      <div className="chart-head">
        {series.length >= 2 ? <Legend series={series} /> : <span />}
        <button type="button" className="link" onClick={() => setTable(!table)}>
          {table ? "グラフで見る" : "表で見る"}
        </button>
      </div>
      {table ? (
        <DataTable categories={categories} series={series} />
      ) : (
        <div className="chart-area">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="月ごとのグラフ">
            {ys.map((v) => (
              <g key={v}>
                <line x1={pad.left} x2={W - pad.right} y1={y(v)} y2={y(v)} className="grid" />
                <text x={pad.left - 8} y={y(v) + 4} textAnchor="end" className="axis">
                  {compactYen(v)}
                </text>
              </g>
            ))}
            {categories.map((c, i) => {
              const x0 = pad.left + band * i;
              const groupW = stacked ? barW : barW * series.length + GAP * (series.length - 1);
              const start = x0 + (band - groupW) / 2;
              let acc = 0;
              const visible = series.filter((s) => pos(s.values[i] ?? 0) > 0);
              const last = visible.at(-1);
              return (
                <g key={c}>
                  {series.map((s, k) => {
                    const v = pos(s.values[i] ?? 0);
                    if (stacked) {
                      const y0 = y(acc) - (acc > 0 ? GAP : 0);
                      acc += v;
                      return <path key={s.name} d={bar(start, y0, y(acc), s === last)} fill={s.color} />;
                    }
                    return (
                      <path key={s.name} d={bar(start + k * (barW + GAP), y(0), y(v), true)} fill={s.color} />
                    );
                  })}
                  <text x={x0 + band / 2} y={H - 8} textAnchor="middle" className="axis">
                    {shortMonth(c)}
                  </text>
                  {/* 当たり判定は棒より大きく、月の帯全体 */}
                  {/* biome-ignore lint/a11y/useSemanticElements: SVG の中には button を置けないため rect に役割を付ける */}
                  <rect
                    x={x0}
                    y={pad.top}
                    width={band}
                    height={plotH}
                    className={hover === i ? "hit active" : "hit"}
                    role="button"
                    aria-label={`${monthLabel(c)}: ${series.map((s) => `${s.name} ${yen(s.values[i] ?? 0)}`).join("、")}`}
                    tabIndex={0}
                    onPointerEnter={() => setHover(i)}
                    onPointerLeave={() => setHover(null)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                  />
                </g>
              );
            })}
            <line x1={pad.left} x2={W - pad.right} y1={y(0)} y2={y(0)} className="baseline" />
          </svg>
          {hover !== null && (
            <div
              className="tooltip"
              style={{
                left: `${((pad.left + band * (hover + 0.5)) / W) * 100}%`,
                transform:
                  hover > categories.length / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)",
              }}
            >
              <div className="tooltip-title">{monthLabel(categories[hover] as string)}</div>
              {series.map((s) => (
                <div key={s.name} className="tooltip-row">
                  <i style={{ background: s.color }} />
                  <strong>{yen(s.values[hover] ?? 0)}</strong>
                  <span>{s.name}</span>
                </div>
              ))}
              {(() => {
                const e = props.extra?.(hover);
                return e ? (
                  <div className="tooltip-row">
                    <i />
                    <strong>{yen(e.value)}</strong>
                    <span>{e.label}</span>
                  </div>
                ) : null;
              })()}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
