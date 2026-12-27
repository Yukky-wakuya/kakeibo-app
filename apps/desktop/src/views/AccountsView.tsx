import { type AccountBalance, type AccountUsage, parseYen } from "@oiko/core";
import { useState } from "react";
import { Feedback } from "../components/Feedback";
import { localDate, yen } from "../format";
import { useRevision } from "../hooks/revision";
import { type Run, useAction } from "../hooks/useAction";
import { useData } from "../hooks/useData";
import { useServices } from "../services";

/** 削除の確認。取引・ルールで使われていれば移動先を選ばせる */
function DeleteBox({
  b,
  others,
  run,
  onClose,
}: {
  b: AccountBalance;
  others: AccountBalance[];
  run: Run;
  onClose: () => void;
}) {
  const { repo } = useServices();
  const usage = useData<AccountUsage>(() => repo.accountUsage(b.accountId), [b.accountId]);
  const [moveTo, setMoveTo] = useState<number | null>(null);
  if (!usage.data) return null;
  const { transactions, rules } = usage.data;
  const used = transactions + rules > 0;
  return (
    <div className="delete-box" data-testid="account-delete-box">
      {used ? (
        <>
          <span>
            取引 {transactions} 件{rules > 0 ? `・ルール ${rules} 件` : ""}で使われています。移動先:
          </span>
          <select
            value={moveTo ?? ""}
            onChange={(e) => setMoveTo(e.target.value === "" ? null : Number(e.target.value))}
            data-testid="account-move-to"
          >
            <option value="">（選んでください）</option>
            {others.map((o) => (
              <option key={o.accountId} value={o.accountId}>
                {o.name}
              </option>
            ))}
          </select>
        </>
      ) : (
        <span>この口座を使う取引・ルールはありません。</span>
      )}
      <button
        type="button"
        className="danger"
        disabled={used && moveTo === null}
        onClick={() =>
          void run(() => repo.deleteAccount(b.accountId, moveTo ?? undefined)).then((ok) => ok && onClose())
        }
        data-testid="account-delete-confirm"
      >
        削除する
      </button>
      <button type="button" onClick={onClose}>
        取消
      </button>
    </div>
  );
}

function AccountRow({ b, others, run }: { b: AccountBalance; others: AccountBalance[]; run: Run }) {
  const { repo } = useServices();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [asOf, setAsOf] = useState(b.asOf ?? localDate());
  const [amount, setAmount] = useState(b.baseAmount === null ? "" : String(b.baseAmount));
  const registered = b.balance !== null;
  return (
    <>
      <tr data-testid="account-row">
        <th>{b.name}</th>
        {editing ? (
          <td colSpan={3}>
            <form
              className="inline"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  const value = parseYen(amount);
                  if (value === null) throw new Error("残高を入力してください");
                  await repo.setAccountBalance(b.accountId, asOf, value);
                }).then((ok) => ok && setEditing(false));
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
              <button
                type="button"
                className="danger"
                onClick={() => setDeleting(!deleting)}
                data-testid="account-delete"
              >
                削除
              </button>
            </td>
          </>
        )}
      </tr>
      {deleting && (
        <tr>
          <td colSpan={4}>
            <DeleteBox b={b} others={others} run={run} onClose={() => setDeleting(false)} />
          </td>
        </tr>
      )}
    </>
  );
}

export function AccountsView() {
  const { repo } = useServices();
  const { revision } = useRevision();
  const { result, run } = useAction();
  const balances = useData(() => repo.listAccountBalances(), [revision]);
  const [newName, setNewName] = useState("");
  const list = balances.data ?? [];
  const registered = list.filter((b) => b.balance !== null);
  const total = registered.reduce((a, b) => a + (b.balance ?? 0), 0);

  return (
    <section>
      <h1>口座</h1>
      <p className="hint">
        口座ごとに「ある日の終わりの残高」を登録すると、それより後の取引で残高を増減させます（入金先なら増え、支払元なら減ります）。
        総資産は残高を登録した口座の合計です。口座を削除するとき、使っている取引やルールは選んだ別の口座へ移します。
      </p>
      <Feedback result={result} loadError={balances.error} />
      <form
        className="inline add"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => repo.createAccount(newName)).then((ok) => ok && setNewName(""));
        }}
      >
        <input
          placeholder="新しい口座の名前（例: 財布、〇〇銀行）"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          data-testid="account-new-name"
        />
        <button type="submit" className="primary" disabled={!newName.trim()} data-testid="account-add">
          口座を追加
        </button>
      </form>
      {list.length === 0 ? (
        <p className="empty">
          口座がありません。上で追加するか、取引を取り込む・ダッシュボードから書き込むと口座が登録されます。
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
                <AccountRow
                  key={`${b.accountId}-${b.asOf}-${b.baseAmount}`}
                  b={b}
                  others={list.filter((o) => o.accountId !== b.accountId)}
                  run={run}
                />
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
