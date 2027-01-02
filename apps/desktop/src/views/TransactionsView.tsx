import { type Category, isCounted, type LedgerRow, monthPeriod, type TransactionFilter } from "@oiko/core";
import { useMemo, useState } from "react";
import { type CategoryStyle, categoryStyles } from "../categoryStyle";
import { CategoryOptions, CategorySelect } from "../components/CategorySelect";
import { DateCell } from "../components/DateCell";
import { ExclusionRules } from "../components/ExclusionRules";
import { Feedback } from "../components/Feedback";
import { LinkPanel } from "../components/LinkPanel";
import { StoreCell } from "../components/StoreCell";
import { TransferRules } from "../components/TransferRules";
import { KIND_LABEL, LINK_LABEL, monthLabel, yen } from "../format";
import { useRevision } from "../hooks/revision";
import { type Run, useAction } from "../hooks/useAction";
import { useData } from "../hooks/useData";
import { useLedgerTarget } from "../navigation";
import { useServices } from "../services";

const PAGE = 200;

function Row({
  row,
  categories,
  frequent,
  style,
  run,
  picked,
  onPick,
  onOpenLink,
}: {
  row: LedgerRow;
  categories: Category[];
  frequent: number[];
  style: (categoryId: number | null) => CategoryStyle;
  run: Run;
  picked: boolean;
  onPick: (checked: boolean) => void;
  onOpenLink: () => void;
}) {
  const { repo } = useServices();
  const assign = (id: number | null) =>
    run(async () => {
      const others = await repo.assignCategory(row.id, id);
      return others > 0 ? `同じお店「${row.store}」の取引 ${others} 件も同じカテゴリにしました` : undefined;
    });
  const account =
    row.kind === "transfer"
      ? `${row.fromAccount ?? "-"} → ${row.toAccount ?? "-"}`
      : (row.fromAccount ?? row.toAccount ?? "");
  const sign = row.kind === "income" ? "plus" : row.kind === "payment" ? "minus" : "neutral";
  return (
    <tr className={`${isCounted(row) ? "" : "excluded"} ${picked ? "picked" : ""}`}>
      <td className="center">
        <input
          type="checkbox"
          checked={picked}
          aria-label={`${row.date} ${row.store || row.item} を結びつけに選ぶ`}
          onChange={(e) => onPick(e.target.checked)}
          data-testid="tx-pick"
        />
      </td>
      <td className="date">
        <DateCell row={row} run={run} />
      </td>
      <td>
        <span className={`kind ${row.kind}`}>{KIND_LABEL[row.kind]}</span>
      </td>
      <td>
        {row.categoryKind ? (
          <div className="category-cell">
            <span className="cat-icon" style={{ borderColor: style(row.categoryId).color }} />
            <CategorySelect
              categories={categories}
              kind={row.categoryKind}
              value={row.categoryId}
              frequent={frequent}
              onChange={(id) => void assign(id)}
            />
          </div>
        ) : (
          <span className="muted">-</span>
        )}
      </td>
      <td className="account">{account}</td>
      <td className="store">
        <StoreCell row={row} run={run} />
      </td>
      <td className="memo">{row.memo}</td>
      <td className={`amount ${sign}`}>{yen(row.amount)}</td>
      <td className="center">
        <input
          type="checkbox"
          checked={row.includeInTotals}
          title="集計に含める"
          onChange={(e) => {
            const includeInTotals = e.target.checked;
            void run(() => repo.updateTransaction(row.id, { includeInTotals }));
          }}
        />
        {row.exclusionRuleId !== null && (
          <span
            className="badge off"
            title="除外ルールに当てはまるため、集計に入りません"
            data-testid="excluded-badge"
          >
            ルールで集計外
          </span>
        )}
        {row.link && (
          <button
            type="button"
            className={row.link.counted ? "badge" : "badge off"}
            onClick={onOpenLink}
            title={`${LINK_LABEL[row.link.kind]}の組で集計に${row.link.counted ? "使う" : "使わない"}側（${row.sourceLabel}）。押すと組を表示`}
            data-testid="link-badge"
          >
            {row.link.counted ? LINK_LABEL[row.link.kind] : `${LINK_LABEL[row.link.kind]}で集計外`}
          </button>
        )}
      </td>
    </tr>
  );
}

export function TransactionsView() {
  const { repo } = useServices();
  const { revision } = useRevision();
  const { busy, result, run } = useAction();
  const target = useLedgerTarget();
  const [month, setMonth] = useState<string>(target?.month ?? "");
  const [categoryId, setCategoryId] = useState<number | "none" | null>(target?.categoryId ?? null);
  const [keyword, setKeyword] = useState("");
  const [linked, setLinked] = useState(false);
  const [page, setPage] = useState(0);
  /** 結びつけに選んだ取引。絞り込みやページを変えても残す */
  const [selected, setSelected] = useState<LedgerRow[]>([]);

  const filter = useMemo<TransactionFilter>(() => {
    const f: TransactionFilter = {};
    if (month) Object.assign(f, monthPeriod(month));
    if (categoryId !== null) f.categoryId = categoryId;
    if (keyword.trim()) f.keyword = keyword.trim();
    if (linked) f.linked = true;
    return f;
  }, [month, categoryId, keyword, linked]);

  const meta = useData(
    async () => ({
      months: await repo.listMonths(),
      categories: await repo.listCategories(),
      frequent: await repo.listFrequentCategories(),
    }),
    [revision],
  );
  const rows = useData(
    async () => ({
      items: await repo.listTransactions({ ...filter, limit: PAGE, offset: page * PAGE }),
      total: await repo.countTransactions(filter),
    }),
    [filter, page, revision],
  );

  const categories = meta.data?.categories ?? [];
  const style = useMemo(() => categoryStyles(categories), [categories]);
  const total = rows.data?.total ?? 0;
  // 選んだ後に日付などを直したら、直した後の内容で扱う
  const current = selected.map((s) => rows.data?.items.find((r) => r.id === s.id) ?? s);

  return (
    <section>
      <h1>取引一覧</h1>
      <div className="filters">
        <select
          value={month}
          onChange={(e) => {
            setMonth(e.target.value);
            setPage(0);
          }}
          data-testid="filter-month"
        >
          <option value="">すべての期間</option>
          {meta.data?.months.map((m) => (
            <option key={m} value={m}>
              {monthLabel(m)}
            </option>
          ))}
        </select>
        <select
          value={categoryId ?? ""}
          aria-label="カテゴリで絞り込む"
          onChange={(e) => {
            const v = e.target.value;
            setCategoryId(v === "" ? null : v === "none" ? v : Number(v));
            setPage(0);
          }}
          data-testid="filter-category"
        >
          <option value="">すべてのカテゴリ</option>
          <option value="none">未分類だけ</option>
          {(["expense", "income"] as const).map((kind) => (
            <CategoryOptions
              key={kind}
              categories={categories}
              kind={kind}
              value={categoryId === "none" ? null : categoryId}
            />
          ))}
        </select>
        <input
          type="search"
          placeholder="お店・品目・メモ・口座で検索"
          value={keyword}
          onChange={(e) => {
            setKeyword(e.target.value);
            setPage(0);
          }}
        />
        <label>
          <input
            type="checkbox"
            checked={linked}
            onChange={(e) => {
              setLinked(e.target.checked);
              setPage(0);
            }}
            data-testid="filter-linked"
          />
          結びつけた取引だけ
        </label>
        <span className="count" data-testid="tx-count">
          {total} 件
        </span>
      </div>
      <p className="hint">
        左の欄で取引を選ぶと、照合（明細と請求の重なり）・重複・振替として結びつけられます。1
        件だけ選ぶと相手の候補も探します。日付・お店・品目は押すと直せます。元の記録は変わりません。
      </p>
      <TransferRules run={run} />
      <ExclusionRules categories={categories} run={run} />
      <div className="sticky-feedback">
        <Feedback result={result} loadError={meta.error ?? rows.error} />
      </div>
      {total === 0 && rows.data ? (
        <p className="empty">
          {filter.from || filter.categoryId !== undefined || filter.keyword || filter.linked
            ? "条件に合う取引がありません。"
            : "取引がありません。「取り込み」から CSV を読み込んでください。"}
        </p>
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th>選択</th>
              <th>日付</th>
              <th>種類</th>
              <th>カテゴリ</th>
              <th>口座</th>
              <th>お店・品目</th>
              <th>メモ</th>
              <th className="amount">金額</th>
              <th>集計</th>
            </tr>
          </thead>
          <tbody>
            {rows.data?.items.map((r) => (
              <Row
                key={r.id}
                row={r}
                categories={categories}
                frequent={meta.data?.frequent ?? []}
                style={style}
                run={run}
                picked={selected.some((x) => x.id === r.id)}
                onPick={(on) => setSelected(on ? [...selected, r] : selected.filter((x) => x.id !== r.id))}
                onOpenLink={() => setSelected([r])}
              />
            ))}
          </tbody>
        </table>
      )}
      {total > PAGE && (
        <div className="pager">
          <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
            前へ
          </button>
          <span>
            {page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} / {total}
          </span>
          <button type="button" disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>
            次へ
          </button>
        </div>
      )}
      {selected.length > 0 && <LinkPanel rows={current} busy={busy} run={run} onSelect={setSelected} />}
    </section>
  );
}
