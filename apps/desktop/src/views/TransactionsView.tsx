import { type Category, isCounted, type LedgerRow, type Person, type TransactionFilter } from "@oiko/core";
import { useMemo, useState } from "react";
import { errorMessage, KIND_LABEL, LINK_LABEL, monthRange, yen } from "../format";
import { useRevision } from "../revision";
import { useServices } from "../services";
import { useData } from "../useData";

const PAGE = 200;

export function CategorySelect(props: {
  categories: Category[];
  kind: "expense" | "income";
  value: number | null;
  onChange: (id: number | null) => void;
  allowNone?: boolean;
  noneLabel?: string;
}) {
  const tops = props.categories.filter((c) => c.kind === props.kind && c.parentId === null);
  return (
    <select
      value={props.value ?? ""}
      onChange={(e) => props.onChange(e.target.value === "" ? null : Number(e.target.value))}
    >
      {(props.allowNone ?? true) && <option value="">{props.noneLabel ?? "（未分類）"}</option>}
      {tops.map((t) => (
        <optgroup key={t.id} label={t.name}>
          <option value={t.id}>{t.name}</option>
          {props.categories
            .filter((c) => c.parentId === t.id && (!c.hidden || c.id === props.value))
            .map((c) => (
              <option key={c.id} value={c.id}>
                {t.name} / {c.name}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}

function Row({
  row,
  categories,
  persons,
  onChanged,
}: {
  row: LedgerRow;
  categories: Category[];
  persons: Person[];
  onChanged: () => void;
}) {
  const { repo } = useServices();
  const [err, setErr] = useState<string | null>(null);
  const patch = async (p: Parameters<typeof repo.updateTransaction>[1]) => {
    try {
      await repo.updateTransaction(row.id, p);
      onChanged();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  const account =
    row.kind === "transfer"
      ? `${row.fromAccount ?? "-"} → ${row.toAccount ?? "-"}`
      : (row.fromAccount ?? row.toAccount ?? "");
  const sign = row.kind === "income" ? "plus" : row.kind === "payment" ? "minus" : "neutral";
  return (
    <tr className={isCounted(row) ? "" : "excluded"} title={err ?? undefined}>
      <td className="date">{row.date}</td>
      <td>
        <span className={`kind ${row.kind}`}>{KIND_LABEL[row.kind]}</span>
      </td>
      <td>
        {row.categoryKind ? (
          <CategorySelect
            categories={categories}
            kind={row.categoryKind}
            value={row.categoryId}
            onChange={(id) => void patch({ categoryId: id })}
          />
        ) : (
          <span className="muted">-</span>
        )}
      </td>
      <td className="account">{account}</td>
      <td className="store">
        <div>{row.store}</div>
        {row.item && <div className="sub">{row.item}</div>}
      </td>
      <td className="memo">{row.memo}</td>
      <td className={`amount ${sign}`}>{yen(row.amount)}</td>
      <td>
        {row.kind === "payment" || row.kind === "income" ? (
          <div className="person">
            <select
              value={row.personId ?? ""}
              className={row.personManual ? "manual" : ""}
              onChange={(e) =>
                void patch({ personId: e.target.value === "" ? null : Number(e.target.value) })
              }
            >
              <option value="">未設定</option>
              {persons.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {row.personManual && (
              <button
                type="button"
                className="link"
                title="ルールに戻す"
                onClick={() => void patch({ resetPersonToRules: true })}
              >
                ↺
              </button>
            )}
          </div>
        ) : null}
      </td>
      <td className="center">
        <input
          type="checkbox"
          checked={row.includeInTotals}
          title="集計に含める"
          onChange={(e) => void patch({ includeInTotals: e.target.checked })}
        />
        {row.link && (
          <span
            className={row.link.counted ? "badge" : "badge off"}
            title={`${LINK_LABEL[row.link.kind]}の組で集計に${row.link.counted ? "使う" : "使わない"}側（${row.sourceLabel}）`}
            data-testid="link-badge"
          >
            {row.link.counted ? LINK_LABEL[row.link.kind] : `${LINK_LABEL[row.link.kind]}で集計外`}
          </span>
        )}
      </td>
    </tr>
  );
}

export function TransactionsView() {
  const { repo } = useServices();
  const { revision, bump } = useRevision();
  const [month, setMonth] = useState<string>("");
  const [personId, setPersonId] = useState<string>("all");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(0);

  const filter = useMemo<TransactionFilter>(() => {
    const f: TransactionFilter = {};
    if (month) Object.assign(f, monthRange(month));
    if (personId === "none") f.personId = null;
    else if (personId !== "all") f.personId = Number(personId);
    if (categoryId !== null) f.categoryId = categoryId;
    if (keyword.trim()) f.keyword = keyword.trim();
    return f;
  }, [month, personId, categoryId, keyword]);

  const meta = useData(
    async () => ({
      months: await repo.listMonths(),
      categories: await repo.listCategories(),
      persons: await repo.listPersons(),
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
  const persons = meta.data?.persons ?? [];
  const total = rows.data?.total ?? 0;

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
              {m.replace("-", "年")}月
            </option>
          ))}
        </select>
        <select
          value={personId}
          onChange={(e) => {
            setPersonId(e.target.value);
            setPage(0);
          }}
        >
          <option value="all">すべての負担者</option>
          <option value="none">未設定のみ</option>
          {persons.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <CategorySelect
          categories={categories}
          kind="expense"
          value={categoryId}
          onChange={(id) => {
            setCategoryId(id);
            setPage(0);
          }}
          noneLabel="すべてのカテゴリ（支出）"
        />
        <input
          type="search"
          placeholder="お店・品目・メモ・口座で検索"
          value={keyword}
          onChange={(e) => {
            setKeyword(e.target.value);
            setPage(0);
          }}
        />
        <span className="count" data-testid="tx-count">
          {total} 件
        </span>
      </div>
      {rows.error && <p className="error">{rows.error}</p>}
      {total === 0 && rows.data ? (
        <p className="empty">取引がありません。「取り込み」から Zaim の CSV を読み込んでください。</p>
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th>日付</th>
              <th>種類</th>
              <th>カテゴリ</th>
              <th>口座</th>
              <th>お店・品目</th>
              <th>メモ</th>
              <th className="amount">金額</th>
              <th>負担者</th>
              <th>集計</th>
            </tr>
          </thead>
          <tbody>
            {rows.data?.items.map((r) => (
              <Row key={r.id} row={r} categories={categories} persons={persons} onChanged={bump} />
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
    </section>
  );
}
