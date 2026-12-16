import type { MonthlySummary } from "@oiko/core";
import { useMemo, useState } from "react";
import { yen } from "../format";
import { useRevision } from "../revision";
import { useServices } from "../services";
import { useData } from "../useData";

/**
 * 系列の色（dataviz の参照パレットの先頭から固定順。白い面に対して検証済み:
 * 隣接の CVD ΔE ≥ 11.8、通常視 ΔE ≥ 20.5。3:1 に届かない色があるため、値のラベルと表で補う）
 */
const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"] as const;
/** 「未設定」「その他」用の中立色（系列の色は使わない） */
const NEUTRAL = "#a8a49b";

const monthLabel = (m: string) => `${Number(m.slice(5))}月`;
const fullMonth = (m: string) => `${m.slice(0, 4)}年${Number(m.slice(5))}月`;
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
            <th>{fullMonth(c)}</th>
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
function ColumnChart(props: {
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
                    {monthLabel(c)}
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
                    aria-label={`${fullMonth(c)}: ${series.map((s) => `${s.name} ${yen(s.values[i] ?? 0)}`).join("、")}`}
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
              <div className="tooltip-title">{fullMonth(categories[hover] as string)}</div>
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

/** 横棒の一覧（1 系列。値は棒の外に表示） */
function BarList({ items, color }: { items: { label: string; value: number }[]; color: string }) {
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
                <th>{i.label}</th>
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
              <span className="barlist-label">{i.label}</span>
              <span className="barlist-track">
                <span
                  className="barlist-bar"
                  style={{ width: `${(Math.max(0, i.value) / max) * 100}%`, background: color }}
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

/** 上位 n 件と残りにまとめる（「その他」という名前のカテゴリと区別するため件数を書く） */
function topN(list: { key: string; amount: number }[], n: number) {
  const sorted = [...list].sort((a, b) => b.amount - a.amount);
  const head = sorted.slice(0, n).map((x) => ({ label: x.key, value: x.amount }));
  const rest = sorted.slice(n).reduce((s, x) => s + x.amount, 0);
  return sorted.length > n ? [...head, { label: `ほか ${sorted.length - n} 件`, value: rest }] : head;
}

export function ChartsView() {
  const { repo } = useServices();
  const { revision } = useRevision();
  const [span, setSpan] = useState(12);
  const data = useData(async () => {
    const months = (await repo.listMonths()).slice(0, 24).reverse();
    const summaries: MonthlySummary[] = [];
    for (const m of months) summaries.push(await repo.monthlySummary(m));
    return { summaries, persons: await repo.listPersons() };
  }, [revision]);
  const summaries = useMemo(() => (data.data?.summaries ?? []).slice(-span), [data.data, span]);
  const months = summaries.map((s) => s.month);
  const [month, setMonth] = useState<string | null>(null);
  const selected = summaries.find((s) => s.month === month) ?? summaries.at(-1);

  // 負担者は登録順で色を固定する（絞り込みで色が入れ替わらないように）。5 人目以降と未設定は中立色の「その他・未設定」
  const personSeries: Series[] = useMemo(() => {
    const persons = data.data?.persons ?? [];
    const named = persons.slice(0, SERIES.length).map((p, k) => ({
      name: p.name,
      color: SERIES[k] as string,
      values: summaries.map((s) => s.expenseByPerson.find((x) => x.id === p.id)?.amount ?? 0),
    }));
    const namedIds = new Set(persons.slice(0, SERIES.length).map((p) => p.id));
    const rest = summaries.map((s) =>
      s.expenseByPerson.filter((x) => x.id === null || !namedIds.has(x.id)).reduce((a, x) => a + x.amount, 0),
    );
    return rest.some((v) => v !== 0)
      ? [...named, { name: "その他・未設定", color: NEUTRAL, values: rest }]
      : named;
  }, [data.data, summaries]);

  if (data.data && summaries.length === 0) {
    return (
      <section>
        <h1>グラフ</h1>
        <p className="empty">取引がありません。「取り込み」から CSV を読み込んでください。</p>
      </section>
    );
  }

  return (
    <section>
      <h1>グラフ</h1>
      <div className="filters">
        <select value={span} onChange={(e) => setSpan(Number(e.target.value))} data-testid="chart-span">
          <option value={6}>直近 6 か月</option>
          <option value={12}>直近 12 か月</option>
          <option value={24}>直近 24 か月</option>
        </select>
        <span className="muted">照合・重複・振替で集計外にした取引は含みません。</span>
      </div>

      <div className="card">
        <h2>月ごとの収入と支出</h2>
        <ColumnChart
          testId="chart-trend"
          categories={months}
          series={[
            { name: "収入", color: SERIES[0], values: summaries.map((s) => s.income) },
            { name: "支出", color: SERIES[1], values: summaries.map((s) => s.expense) },
          ]}
          extra={(i) => ({ label: "収支", value: summaries[i]?.balance ?? 0 })}
        />
      </div>

      <div className="card">
        <div className="toolbar">
          <h2 className="grow">カテゴリ別の支出</h2>
          <select
            value={selected?.month ?? ""}
            onChange={(e) => setMonth(e.target.value)}
            data-testid="chart-month"
          >
            {[...months].reverse().map((m) => (
              <option key={m} value={m}>
                {fullMonth(m)}
              </option>
            ))}
          </select>
        </div>
        {selected && <BarList items={topN(selected.expenseByCategory, 8)} color={SERIES[0]} />}
      </div>

      <div className="card">
        <h2>負担者別の支出の推移</h2>
        {personSeries.length > 0 ? (
          <ColumnChart testId="chart-persons" categories={months} series={personSeries} stacked />
        ) : (
          <p className="muted">負担者を登録すると表示されます。</p>
        )}
      </div>
    </section>
  );
}
