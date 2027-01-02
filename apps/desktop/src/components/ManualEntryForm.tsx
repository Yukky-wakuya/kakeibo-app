import { addManualTransaction, type Category, type ManualEntryInput, parseYen } from "@oiko/core";
import { useState } from "react";
import { errorMessage, localDate, yen } from "../format";
import { useRevision } from "../hooks/revision";
import { useServices } from "../services";
import { CategorySelect } from "./CategorySelect";

const KIND_TABS = [
  { kind: "payment", label: "支出" },
  { kind: "income", label: "収入" },
  { kind: "transfer", label: "振替" },
] as const;

/** 取引を手で書き込むフォーム */
export function ManualEntryForm({
  categories,
  frequent,
  accounts,
  compact = false,
}: {
  categories: Category[];
  frequent: number[];
  accounts: string[];
  /** 狭いときは、品目とメモの欄を出さない */
  compact?: boolean;
}) {
  const { repo } = useServices();
  const { bump } = useRevision();
  const [kind, setKind] = useState<ManualEntryInput["kind"]>("payment");
  const [date, setDate] = useState(() => localDate());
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
    const value = parseYen(amount);
    if (value === null || Number.isNaN(value)) {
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
      item: compact ? "" : item,
      memo: compact ? "" : memo,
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
            frequent={frequent}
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
      {!compact && (
        <>
          <label>
            <span>品目</span>
            <input value={item} onChange={(e) => setItem(e.target.value)} />
          </label>
          <label>
            <span>メモ</span>
            <input value={memo} onChange={(e) => setMemo(e.target.value)} />
          </label>
        </>
      )}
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
