import { useState } from "react";
import { useRevision } from "../hooks/revision";
import type { Run } from "../hooks/useAction";
import { useData } from "../hooks/useData";
import { useServices } from "../services";
import { Feedback } from "./Feedback";

/** 相手の記録がない振替（カードの引き落としなど）を、取り込みのたびに集計から外すルール */
export function TransferRules({ run }: { run: Run }) {
  const { repo } = useServices();
  const { revision } = useRevision();
  const data = useData(
    async () => ({ accounts: await repo.listAccounts(), rules: await repo.listTransferRules() }),
    [revision],
  );
  const [pattern, setPattern] = useState("");
  const [accountId, setAccountId] = useState<number | null>(null);
  const rules = data.data?.rules ?? [];
  const accountName = (id: number | null) =>
    id === null ? "すべての口座" : (data.data?.accounts.find((a) => a.id === id)?.name ?? "?");
  return (
    <details className="card transfer-rules" data-testid="transfer-rules">
      <summary>振替ルール（{rules.length} 件）</summary>
      <p className="muted">
        カードの引き落としのように相手の記録がない振替を、追加したときと取り込みのたびに集計から外します。
      </p>
      <Feedback loadError={data.error} />
      <ul className="list">
        {rules.map((r) => (
          <li key={r.id}>
            <span className="grow">
              お店に「{r.storePattern}」を含む（{accountName(r.accountId)}）
              <span className="muted"> 該当 {r.applied} 件</span>
            </span>
            <button
              type="button"
              className="danger"
              onClick={() => void run(() => repo.deleteTransferRule(r.id))}
            >
              削除
            </button>
          </li>
        ))}
      </ul>
      <form
        className="inline"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => repo.createTransferRule({ storePattern: pattern, accountId })).then(
            (ok) => ok && setPattern(""),
          );
        }}
      >
        <input
          placeholder="お店に含まれる文字（例: カードサービス）"
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          data-testid="transfer-pattern"
        />
        <select
          value={accountId ?? ""}
          aria-label="ルールを使う口座"
          onChange={(e) => setAccountId(e.target.value === "" ? null : Number(e.target.value))}
        >
          <option value="">すべての口座</option>
          {data.data?.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <button type="submit" disabled={!pattern.trim()} data-testid="transfer-rule-add">
          追加
        </button>
      </form>
    </details>
  );
}
