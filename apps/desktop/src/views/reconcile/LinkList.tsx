import type { LedgerRow, Link } from "@oiko/core";
import { Feedback } from "../../components/Feedback";
import { yen } from "../../format";
import { useAction } from "../../hooks/useAction";
import { useServices } from "../../services";
import { Line, PREFER_LABEL } from "./shared";

/** 結びつけた組の一覧。集計に使う側の変更と解除 */
export function LinkList({ links, rows }: { links: Link[]; rows: Map<number, LedgerRow> }) {
  const { repo } = useServices();
  const { result, run } = useAction();
  if (links.length === 0) return <p className="muted">まだ結びつけた組はありません。</p>;
  return (
    <div data-testid="link-list">
      <Feedback result={result} />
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
                onChange={(e) => {
                  const role = e.target.value;
                  void run(() => repo.setLinkCountedRole(l.id, role));
                }}
                title="この組で集計に使う側"
              >
                <option value="detail">{PREFER_LABEL.detail}</option>
                <option value="charge">{PREFER_LABEL.charge}</option>
              </select>
              <div className="toolbar">
                {diff !== 0 && <span className="badge warn">差額 {yen(diff)}</span>}
                <button type="button" className="link" onClick={() => void run(() => repo.deleteLink(l.id))}>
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
