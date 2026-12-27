import { addManualTransaction, budgetStatus, type Category, type ManualEntryInput } from "@oiko/core";
import { useEffect, useMemo, useState } from "react";
import { categoryStyles, NEUTRAL } from "../categoryStyle";
import { errorMessage, parseAmount, yen } from "../format";
import { useNavigate } from "../navigation";
import { useRevision } from "../revision";
import { useServices } from "../services";
import { useData } from "../useData";
import { BudgetList } from "./BudgetList";
import { PieChart, type PieItem } from "./PieChart";
import { CategorySelect } from "./TransactionsView";

/** 円グラフに出すカテゴリの数（残りは「ほか N 件」にまとめる。パレット 8 色の内に収める） */
const PIE_TOP = 7;

const pad = (n: number) => String(n).padStart(2, "0");
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const fullMonth = (m: string) => `${m.slice(0, 4)}年${Number(m.slice(5))}月`;

const KIND_TABS = [
  { kind: "payment", label: "支出" },
  { kind: "income", label: "収入" },
  { kind: "transfer", label: "振替" },
] as const;

function ManualEntryForm({ categories, accounts }: { categories: Category[]; accounts: string[] }) {
  const { repo } = useServices();
  const { bump } = useRevision();
  const [kind, setKind] = useState<ManualEntryInput["kind"]>("payment");
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [store, setStore] = useState("");
  const [item, setItem] = useState("");
  const [memo, setMemo] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const value = parseAmount(amount);
    if (Number.isNaN(value)) {
      setMessage({ ok: false, text: "金額は整数（円）で入力してください" });
      return;
    }
    const cat = categories.find((c) => c.id === categoryId);
    const parent = cat?.parentId == null ? null : categories.find((c) => c.id === cat.parentId);
    const input: ManualEntryInput = {
      kind,
      date,
      amount: value,
      category: parent ? parent.name : (cat?.name ?? null),
      subcategory: parent ? (cat?.name ?? null) : null,
      fromAccount: kind === "income" ? null : from,
      toAccount: kind === "payment" ? null : to,
      store,
      item,
      memo,
    };
    setBusy(true);
    try {
      await addManualTransaction(repo, input, crypto.randomUUID());
      const label = KIND_TABS.find((t) => t.kind === kind)?.label;
      setMessage({ ok: true, text: `${date} の${label} ${yen(value)} を追加しました` });
      setAmount("");
      setStore("");
      setItem("");
      setMemo("");
      bump();
    } catch (e) {
      setMessage({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="entry-form"
      data-testid="entry-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="segmented" role="tablist">
        {KIND_TABS.map((t) => (
          <button
            key={t.kind}
            type="button"
            role="tab"
            aria-selected={kind === t.kind}
            className={kind === t.kind ? `active ${t.kind}` : ""}
            onClick={() => {
              setKind(t.kind);
              setCategoryId(null);
            }}
            data-testid={`entry-kind-${t.kind}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <label>
        <span>日付</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </label>
      <label>
        <span>金額</span>
        <input
          inputMode="numeric"
          placeholder="1200"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          data-testid="entry-amount"
          required
        />
      </label>
      {kind !== "transfer" && (
        <label htmlFor="entry-category">
          <span>カテゴリ</span>
          <CategorySelect
            id="entry-category"
            categories={categories}
            kind={kind === "payment" ? "expense" : "income"}
            value={categoryId}
            onChange={setCategoryId}
          />
        </label>
      )}
      {kind !== "income" && (
        <label>
          <span>{kind === "transfer" ? "出金元" : "支払元"}</span>
          <input
            list="entry-accounts"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            placeholder="財布"
            data-testid="entry-from"
          />
        </label>
      )}
      {kind !== "payment" && (
        <label>
          <span>入金先</span>
          <input
            list="entry-accounts"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="銀行"
            data-testid="entry-to"
          />
        </label>
      )}
      <datalist id="entry-accounts">
        {accounts.map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>
      <label>
        <span>お店</span>
        <input value={store} onChange={(e) => setStore(e.target.value)} data-testid="entry-store" />
      </label>
      <label>
        <span>品目</span>
        <input value={item} onChange={(e) => setItem(e.target.value)} />
      </label>
      <label>
        <span>メモ</span>
        <input value={memo} onChange={(e) => setMemo(e.target.value)} />
      </label>
      <div className="entry-actions">
        <button type="submit" className="primary" disabled={busy} data-testid="entry-submit">
          追加
        </button>
        {message && (
          <span className={message.ok ? "notice-inline" : "error-inline"} data-testid="entry-message">
            {message.text}
          </span>
        )}
      </div>
    </form>
  );
}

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
  const current = today().slice(0, 7);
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
              {fullMonth(m)}
            </option>
          ))}
        </select>
      </div>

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
          <h2>{fullMonth(month)}の支出</h2>
          {pieItems.length === 0 ? (
            <p className="muted">支出はありません。</p>
          ) : (
            <PieChart items={pieItems} title={`${fullMonth(month)}のカテゴリ別の支出`} />
          )}
        </div>

        <div className="card">
          <div className="toolbar">
            <h2 className="grow">{fullMonth(month)}の予算</h2>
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
