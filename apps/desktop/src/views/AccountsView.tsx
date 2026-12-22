import type { AccountBalance } from "@oiko/core";
import { useState } from "react";
import { errorMessage, yen } from "../format";
import { useRevision } from "../revision";
import { useServices } from "../services";
import { useData } from "../useData";
import { today } from "./DashboardView";

function AccountRow({ b, run }: { b: AccountBalance; run: (f: () => Promise<unknown>) => Promise<boolean> }) {
  const { repo } = useServices();
  const [editing, setEditing] = useState(false);
  const [asOf, setAsOf] = useState(b.asOf ?? today());
  const [amount, setAmount] = useState(b.baseAmount === null ? "" : String(b.baseAmount));
  const registered = b.balance !== null;
  return (
    <tr data-testid="account-row">
      <th>{b.name}</th>
      {editing ? (
        <td colSpan={3}>
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(amount.replace(/[,¥\s]/g, ""));
              void run(() => repo.setAccountBalance(b.accountId, asOf, n)).then(
                (ok) => ok && setEditing(false),
              );
            }}
          >
            <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
            <span className="muted">の終わりの残高</span>
            <input
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="100000（カードの未払いはマイナス）"
              data-testid="account-amount"
            />
            <button type="submit" className="primary">
              保存
            </button>
            <button type="button" onClick={() => setEditing(false)}>
              取消
            </button>
          </form>
        </td>
      ) : (
        <>
          <td className="muted">{registered ? `${b.asOf} 時点 ${yen(b.baseAmount ?? 0)}` : "未登録"}</td>
          <td className={`amount ${(b.balance ?? 0) < 0 ? "minus" : ""}`} data-testid="account-balance">
            {registered ? yen(b.balance ?? 0) : ""}
          </td>
          <td className="actions">
            <button type="button" onClick={() => setEditing(true)}>
              {registered ? "変更" : "残高を登録"}
            </button>
            {registered && (
              <button type="button" onClick={() => void run(() => repo.clearAccountBalance(b.accountId))}>
                解除
              </button>
            )}
          </td>
        </>
      )}
    </tr>
  );
}

export function AccountsView() {
  const { repo } = useServices();
  const { revision, bump } = useRevision();
  const balances = useData(() => repo.listAccountBalances(), [revision]);
  const [error, setError] = useState<string | null>(null);
  const run = async (f: () => Promise<unknown>) => {
    try {
      setError(null);
      await f();
      bump();
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    }
  };
  const list = balances.data ?? [];
  const registered = list.filter((b) => b.balance !== null);
  const total = registered.reduce((a, b) => a + (b.balance ?? 0), 0);

  return (
    <section>
      <h1>口座</h1>
      <p className="hint">
        口座ごとに「ある日の終わりの残高」を登録すると、それより後の取引で残高を増減させます（入金先なら増え、支払元なら減ります）。
        総資産は残高を登録した口座の合計です。
      </p>
      {error && <p className="error">{error}</p>}
      {list.length === 0 ? (
        <p className="empty">
          口座がありません。取引を取り込むか、ダッシュボードから書き込むと口座が登録されます。
        </p>
      ) : (
        <div className="card">
          <table className="breakdown accounts">
            <thead>
              <tr>
                <th>口座</th>
                <th>基準</th>
                <th className="amount">現在の残高</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((b) => (
                <AccountRow key={`${b.accountId}-${b.asOf}-${b.baseAmount}`} b={b} run={run} />
              ))}
              {registered.length > 0 && (
                <tr className="sum">
                  <th>総資産</th>
                  <td />
                  <td className="amount" data-testid="accounts-total">
                    {yen(total)}
                  </td>
                  <td />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
