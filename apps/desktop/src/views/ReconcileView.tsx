import {
  dayNumber,
  type LedgerRow,
  type Link,
  linkOverlap,
  type NewReconcileRule,
  type OverlapSuggestion,
  overlapPool,
  type ReconcileRule,
  suggestOverlaps,
} from "@oiko/core";
import { useMemo, useState } from "react";
import { errorMessage, yen } from "../format";
import { useRevision } from "../revision";
import { useServices } from "../services";
import { useData } from "../useData";

const PREFER_LABEL = { detail: "明細を集計に使う", charge: "請求を集計に使う" } as const;

const EMPTY: NewReconcileRule = {
  name: "",
  detailAccountId: 0,
  chargeAccountId: 0,
  chargeStorePattern: "",
  windowDays: 7,
  prefer: "detail",
};

const label = (r: LedgerRow) => r.item || r.store || r.memo || "（内容なし）";

function Line({ row }: { row: LedgerRow }) {
  return (
    <div className="line">
      <span className="muted">{row.date.slice(5)}</span>
      <span className="grow" title={`${row.store} ${row.item}`}>
        {label(row)}
      </span>
      <span className="amount">{yen(row.amount)}</span>
    </div>
  );
}

function RuleForm(props: {
  initial: NewReconcileRule;
  accounts: { id: number; name: string }[];
  onSubmit: (r: NewReconcileRule) => Promise<void>;
  onCancel?: () => void;
}) {
  const [rule, setRule] = useState(props.initial);
  const set = <K extends keyof NewReconcileRule>(k: K, v: NewReconcileRule[K]) =>
    setRule({ ...rule, [k]: v });
  const accountSelect = (k: "detailAccountId" | "chargeAccountId") => (
    <select value={rule[k] || ""} onChange={(e) => set(k, Number(e.target.value))} data-testid={`rule-${k}`}>
      <option value="">口座を選ぶ</option>
      {props.accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
    </select>
  );
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void props.onSubmit(rule);
      }}
    >
      <label>
        名前
        <input
          value={rule.name}
          onChange={(e) => set("name", e.target.value)}
          placeholder="例: Amazon とカード"
        />
      </label>
      <div className="field">明細側の口座（品目ごとの記録）{accountSelect("detailAccountId")}</div>
      <div className="field">請求側の口座（カードなど）{accountSelect("chargeAccountId")}</div>
      <label>
        請求のお店に含まれる文字（空ならすべて）
        <input
          value={rule.chargeStorePattern}
          onChange={(e) => set("chargeStorePattern", e.target.value)}
          placeholder="例: Amazon.co.jp"
          data-testid="rule-pattern"
        />
      </label>
      <label>
        日付の許容幅（前後の日数）
        <input
          type="number"
          min={0}
          max={60}
          value={rule.windowDays}
          onChange={(e) => set("windowDays", Number(e.target.value))}
        />
      </label>
      <label>
        重なったとき
        <select
          value={rule.prefer}
          onChange={(e) => set("prefer", e.target.value as NewReconcileRule["prefer"])}
        >
          <option value="detail">{PREFER_LABEL.detail}（カテゴリが細かい）</option>
          <option value="charge">{PREFER_LABEL.charge}（実際の引落額）</option>
        </select>
      </label>
      <div className="toolbar">
        <button type="submit" className="primary" data-testid="rule-save">
          保存
        </button>
        {props.onCancel && (
          <button type="button" onClick={props.onCancel}>
            取消
          </button>
        )}
      </div>
    </form>
  );
}

/** 金額が一致しない重なりを手で結びつける */
function ManualLinker({ rule, onDone }: { rule: ReconcileRule; onDone: () => void }) {
  const { repo } = useServices();
  const { revision } = useRevision();
  const pool = useData(() => overlapPool(repo, rule), [rule, revision]);
  const [chargeId, setChargeId] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const charges = pool.data?.charges ?? [];
  const charge = charges.find((c) => c.id === chargeId) ?? null;
  const near = useMemo(() => {
    if (!charge) return [];
    const day = dayNumber(charge.date);
    return (pool.data?.details ?? [])
      .filter((d) => Math.abs(dayNumber(d.date) - day) <= rule.windowDays)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [charge, pool.data, rule.windowDays]);
  const sum = near.filter((d) => picked.has(d.id)).reduce((s, d) => s + d.amount, 0);

  if (charges.length === 0) return <p className="muted">未照合の請求はありません。</p>;
  return (
    <div className="grid two">
      <div>
        <h3>未照合の請求</h3>
        <div className="picker">
          {charges.map((c) => (
            <label key={c.id} className={c.id === chargeId ? "active" : ""}>
              <input
                type="radio"
                name="charge"
                checked={c.id === chargeId}
                onChange={() => {
                  setChargeId(c.id);
                  setPicked(new Set());
                }}
              />
              <span className="muted">{c.date}</span>
              <span className="grow">{c.store}</span>
              <span className="amount">{yen(c.amount)}</span>
            </label>
          ))}
        </div>
      </div>
      <div>
        <h3>前後 {rule.windowDays} 日の未照合の明細</h3>
        {charge ? (
          <>
            <div className="picker">
              {near.length === 0 && <p className="muted">対象の明細がありません。</p>}
              {near.map((d) => (
                <label key={d.id}>
                  <input
                    type="checkbox"
                    checked={picked.has(d.id)}
                    onChange={(e) => {
                      const next = new Set(picked);
                      if (e.target.checked) next.add(d.id);
                      else next.delete(d.id);
                      setPicked(next);
                    }}
                  />
                  <span className="muted">{d.date}</span>
                  <span className="grow">{label(d)}</span>
                  <span className="amount">{yen(d.amount)}</span>
                </label>
              ))}
            </div>
            <div className="toolbar">
              <span>
                選んだ明細 {yen(sum)} / 請求 {yen(charge.amount)}
                {sum !== charge.amount && picked.size > 0 && (
                  <span className="badge warn">差額 {yen(charge.amount - sum)}</span>
                )}
              </span>
              <button
                type="button"
                className="primary"
                disabled={picked.size === 0}
                onClick={() =>
                  linkOverlap(repo, {
                    chargeIds: [charge.id],
                    detailIds: [...picked],
                    prefer: rule.prefer,
                    ruleId: rule.id,
                  }).then(
                    () => {
                      setChargeId(null);
                      setPicked(new Set());
                      setError(null);
                      onDone();
                    },
                    (e: unknown) => setError(errorMessage(e)),
                  )
                }
              >
                結びつける
              </button>
            </div>
            {error && <p className="error">{error}</p>}
          </>
        ) : (
          <p className="muted">左から請求を選んでください。</p>
        )}
      </div>
    </div>
  );
}

function LinkList({ links, rows }: { links: Link[]; rows: Map<number, LedgerRow> }) {
  const { repo } = useServices();
  const { bump } = useRevision();
  if (links.length === 0) return <p className="muted">まだ結びつけた組はありません。</p>;
  return (
    <div data-testid="link-list">
      {links.map((l) => {
        const side = (role: string) =>
          l.members
            .filter((m) => m.role === role)
            .map((m) => rows.get(m.transactionId))
            .filter((r): r is LedgerRow => r !== undefined);
        const charges = side("charge");
        const details = side("detail");
        const diff = charges.reduce((s, r) => s + r.amount, 0) - details.reduce((s, r) => s + r.amount, 0);
        return (
          <div key={l.id} className="match">
            <div>
              <select
                value={l.countedRole}
                onChange={(e) => void repo.setLinkCountedRole(l.id, e.target.value).then(bump)}
                title="この組で集計に使う側"
              >
                <option value="detail">{PREFER_LABEL.detail}</option>
                <option value="charge">{PREFER_LABEL.charge}</option>
              </select>
              <div className="toolbar">
                {diff !== 0 && <span className="badge warn">差額 {yen(diff)}</span>}
                <button type="button" className="link" onClick={() => void repo.deleteLink(l.id).then(bump)}>
                  解除
                </button>
              </div>
            </div>
            <div className="side">
              <h3>請求{l.countedRole === "charge" ? "（集計に使う）" : ""}</h3>
              {charges.map((r) => (
                <Line key={r.id} row={r} />
              ))}
            </div>
            <div className="side">
              <h3>明細{l.countedRole === "detail" ? "（集計に使う）" : ""}</h3>
              {details.map((r) => (
                <Line key={r.id} row={r} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ReconcileView() {
  const { repo } = useServices();
  const { revision, bump } = useRevision();
  const data = useData(
    async () => ({
      rules: await repo.listReconcileRules(),
      accounts: await repo.listAccounts(),
      links: await repo.listLinks("overlap"),
      rows: await repo.listTransactions({}),
    }),
    [revision],
  );
  const [ruleId, setRuleId] = useState<number | null>(null);
  const [editing, setEditing] = useState<"new" | number | null>(null);
  const [suggestions, setSuggestions] = useState<OverlapSuggestion[] | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [tab, setTab] = useState<"auto" | "manual" | "links">("auto");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const rules = data.data?.rules ?? [];
  const accounts = data.data?.accounts ?? [];
  const rule = rules.find((r) => r.id === ruleId) ?? rules[0] ?? null;
  const rows = useMemo(() => new Map((data.data?.rows ?? []).map((r) => [r.id, r])), [data.data]);
  const accountName = (id: number) => accounts.find((a) => a.id === id)?.name ?? "?";

  const run = async (f: () => Promise<unknown>) => {
    try {
      setError(null);
      await f();
      bump();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const search = async (r: ReconcileRule) => {
    const found = await suggestOverlaps(repo, r);
    setSuggestions(found);
    setChecked(new Set(found.filter((s) => !s.ambiguous).map((s) => s.charge.id)));
    setNotice(found.length === 0 ? "新しい候補はありませんでした。" : null);
  };

  const confirm = (r: ReconcileRule) =>
    run(async () => {
      const chosen = (suggestions ?? []).filter((s) => checked.has(s.charge.id));
      for (const s of chosen) {
        await linkOverlap(repo, {
          chargeIds: [s.charge.id],
          detailIds: s.details.map((d) => d.id),
          prefer: r.prefer,
          ruleId: r.id,
        });
      }
      setNotice(`${chosen.length} 組を結びつけました。`);
      setSuggestions(null);
    });

  // 名前から通販らしい口座を推測して、ルールの入力を手伝う
  const preset = (): NewReconcileRule => {
    const shop = accounts.find((a) => /amazon|楽天市場|yahoo|ショッピング|通販/i.test(a.name));
    const card = accounts.find((a) => a.name.includes("カード"));
    return {
      ...EMPTY,
      name: shop ? `${shop.name} とカード` : "",
      detailAccountId: shop?.id ?? 0,
      chargeAccountId: card?.id ?? 0,
      chargeStorePattern: shop?.name ?? "",
    };
  };

  const editingRule = typeof editing === "number" ? rules.find((r) => r.id === editing) : null;

  return (
    <section>
      <h1>照合（重なりの結びつけ）</h1>
      <p className="hint">
        通販サイトの明細（品目ごと）とカードの請求（注文ごと）のように、同じ支出が 2
        回記録されているものを結びつけ、 どちらを集計に使うかを選びます。結びつけても元の記録は変わりません。
      </p>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}

      <div className="card">
        <h2>照合ルール</h2>
        <ul className="list">
          {rules.map((r) => (
            <li key={r.id} className={rule?.id === r.id ? "selected" : ""}>
              <button
                type="button"
                className="link grow"
                onClick={() => {
                  setRuleId(r.id);
                  setSuggestions(null);
                }}
              >
                <strong>{r.name}</strong>
                <span className="muted">
                  {" "}
                  {accountName(r.detailAccountId)} ⇄ {accountName(r.chargeAccountId)}
                  {r.chargeStorePattern && `（お店に「${r.chargeStorePattern}」）`}・前後 {r.windowDays} 日・
                  {PREFER_LABEL[r.prefer]}
                </span>
              </button>
              <button type="button" onClick={() => setEditing(r.id)}>
                編集
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => void run(() => repo.deleteReconcileRule(r.id))}
                title="ルールで作った組は残ります"
              >
                削除
              </button>
            </li>
          ))}
        </ul>
        {editing === null ? (
          <button
            type="button"
            disabled={!data.data}
            onClick={() => setEditing("new")}
            data-testid="rule-new"
          >
            ルールを追加
          </button>
        ) : (
          <RuleForm
            key={String(editing)}
            initial={editingRule ?? preset()}
            accounts={accounts}
            onCancel={() => setEditing(null)}
            onSubmit={(r) =>
              run(async () => {
                if (editingRule) await repo.updateReconcileRule(editingRule.id, r);
                else setRuleId(await repo.createReconcileRule(r));
                setEditing(null);
                setSuggestions(null);
              })
            }
          />
        )}
      </div>

      {rule && (
        <div className="card">
          <div className="toolbar">
            <h2 className="grow">「{rule.name}」</h2>
            {(["auto", "manual", "links"] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={tab === t ? "primary" : ""}
                onClick={() => setTab(t)}
                data-testid={`tab-${t}`}
              >
                {t === "auto" ? "自動の候補" : t === "manual" ? "手動で結びつける" : "結びつけた組"}
              </button>
            ))}
          </div>

          {tab === "auto" && (
            <>
              <div className="toolbar">
                <button type="button" onClick={() => void search(rule)} data-testid="search">
                  候補を探す
                </button>
                {suggestions && suggestions.length > 0 && (
                  <button
                    type="button"
                    className="primary"
                    disabled={checked.size === 0}
                    onClick={() => void confirm(rule)}
                    data-testid="confirm"
                  >
                    選んだ {checked.size} 組を結びつける
                  </button>
                )}
              </div>
              {suggestions?.map((s) => (
                <div key={s.charge.id} className="match" data-testid="suggestion">
                  <input
                    type="checkbox"
                    checked={checked.has(s.charge.id)}
                    onChange={(e) => {
                      const next = new Set(checked);
                      if (e.target.checked) next.add(s.charge.id);
                      else next.delete(s.charge.id);
                      setChecked(next);
                    }}
                  />
                  <div className="side">
                    <h3>
                      請求{" "}
                      {s.ambiguous && (
                        <span className="badge warn" title="同じ金額になる別の組み合わせがあります">
                          要確認
                        </span>
                      )}
                    </h3>
                    <Line row={s.charge} />
                  </div>
                  <div className="side">
                    <h3>明細 {s.details.length} 件</h3>
                    {s.details.map((d) => (
                      <Line key={d.id} row={d} />
                    ))}
                  </div>
                </div>
              ))}
            </>
          )}
          {tab === "manual" && <ManualLinker rule={rule} onDone={bump} />}
          {tab === "links" && (
            <LinkList links={(data.data?.links ?? []).filter((l) => l.ruleId === rule.id)} rows={rows} />
          )}
        </div>
      )}

      {(data.data?.links ?? []).some((l) => l.ruleId === null) && (
        <div className="card">
          <h2>ルールのない組</h2>
          <LinkList links={(data.data?.links ?? []).filter((l) => l.ruleId === null)} rows={rows} />
        </div>
      )}
    </section>
  );
}
