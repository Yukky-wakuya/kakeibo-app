import {
  linkOverlap,
  type NewReconcileRule,
  type OverlapSuggestion,
  type ReconcileRule,
  suggestOverlaps,
} from "@oiko/core";
import { useMemo, useState } from "react";
import { Feedback } from "../../components/Feedback";
import { withChecked } from "../../format";
import { useRevision } from "../../hooks/revision";
import { useAction } from "../../hooks/useAction";
import { useData } from "../../hooks/useData";
import { useServices } from "../../services";
import { LinkList } from "./LinkList";
import { ManualLinker } from "./ManualLinker";
import { RuleForm } from "./RuleForm";
import { Line, PREFER_LABEL } from "./shared";

const EMPTY: NewReconcileRule = {
  name: "",
  detailAccountId: 0,
  chargeAccountId: 0,
  chargeStorePattern: "",
  windowDays: 7,
  prefer: "detail",
};

export function ReconcileView() {
  const { repo } = useServices();
  const { revision } = useRevision();
  const { busy, result, run } = useAction();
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

  const rules = data.data?.rules ?? [];
  const accounts = data.data?.accounts ?? [];
  const rule = rules.find((r) => r.id === ruleId) ?? rules[0] ?? null;
  const rows = useMemo(() => new Map((data.data?.rows ?? []).map((r) => [r.id, r])), [data.data]);
  const accountName = (id: number) => accounts.find((a) => a.id === id)?.name ?? "?";

  const search = (r: ReconcileRule) =>
    run(async () => {
      const found = await suggestOverlaps(repo, r);
      setSuggestions(found);
      setChecked(new Set(found.filter((s) => !s.ambiguous).map((s) => s.charge.id)));
      return found.length === 0 ? "新しい候補はありませんでした。" : undefined;
    });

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
      setSuggestions(null);
      return `${chosen.length} 組を結びつけました。`;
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
      <Feedback result={result} loadError={data.error} />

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
              void run(async () => {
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
                <button type="button" disabled={busy} onClick={() => void search(rule)} data-testid="search">
                  候補を探す
                </button>
                {suggestions && suggestions.length > 0 && (
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || checked.size === 0}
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
                    onChange={(e) => setChecked(withChecked(checked, s.charge.id, e.target.checked))}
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
          {tab === "manual" && <ManualLinker rule={rule} />}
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
