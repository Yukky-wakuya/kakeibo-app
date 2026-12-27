import type { MonthlySummary } from "@oiko/core";
import { useMemo, useState } from "react";
import { categoryStyles, NEUTRAL, PALETTE } from "../categoryStyle";
import { type BarItem, BarList } from "../components/BarList";
import { ColumnChart } from "../components/ColumnChart";
import { Feedback } from "../components/Feedback";
import { monthLabel } from "../format";
import { useRevision } from "../hooks/revision";
import { useData } from "../hooks/useData";
import { useServices } from "../services";

/** 上位 n 件と残りにまとめる（「その他」という名前のカテゴリと区別するため件数を書く） */
function topN(
  list: { id: number | null; key: string; amount: number }[],
  n: number,
  style: ReturnType<typeof categoryStyles>,
): BarItem[] {
  const sorted = [...list].sort((a, b) => b.amount - a.amount);
  const head = sorted.slice(0, n).map((x) => ({ label: x.key, value: x.amount, ...style(x.id) }));
  const rest = sorted.slice(n).reduce((s, x) => s + x.amount, 0);
  return sorted.length > n
    ? [...head, { label: `ほか ${sorted.length - n} 件`, value: rest, color: NEUTRAL, icon: null }]
    : head;
}

export function ChartsView() {
  const { repo } = useServices();
  const { revision } = useRevision();
  const [span, setSpan] = useState(12);
  const data = useData(async () => {
    const months = (await repo.listMonths()).slice(0, 24).reverse();
    const summaries: MonthlySummary[] = [];
    for (const m of months) summaries.push(await repo.monthlySummary(m));
    return { summaries, categories: await repo.listCategories() };
  }, [revision]);
  const summaries = useMemo(() => (data.data?.summaries ?? []).slice(-span), [data.data, span]);
  const months = summaries.map((s) => s.month);
  const [month, setMonth] = useState<string | null>(null);
  const selected = summaries.find((s) => s.month === month) ?? summaries.at(-1);

  const style = useMemo(() => categoryStyles(data.data?.categories ?? []), [data.data]);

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
      <Feedback loadError={data.error} />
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
            { name: "収入", color: PALETTE[0], values: summaries.map((s) => s.income) },
            { name: "支出", color: PALETTE[1], values: summaries.map((s) => s.expense) },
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
                {monthLabel(m)}
              </option>
            ))}
          </select>
        </div>
        {selected && <BarList items={topN(selected.expenseByCategory, 8, style)} />}
      </div>
    </section>
  );
}
