import { dayNumber, linkOverlap, overlapPool, type ReconcileRule } from "@oiko/core";
import { useMemo, useState } from "react";
import { Feedback } from "../../components/Feedback";
import { withChecked, yen } from "../../format";
import { useRevision } from "../../hooks/revision";
import { useAction } from "../../hooks/useAction";
import { useData } from "../../hooks/useData";
import { useServices } from "../../services";
import { rowLabel } from "./shared";

/** 金額が一致しない重なりを手で結びつける */
export function ManualLinker({ rule }: { rule: ReconcileRule }) {
  const { repo } = useServices();
  const { revision } = useRevision();
  const { busy, result, run } = useAction();
  const pool = useData(() => overlapPool(repo, rule), [rule, revision]);
  const [chargeId, setChargeId] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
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

  if (pool.error) return <Feedback loadError={pool.error} />;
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
                    onChange={(e) => setPicked(withChecked(picked, d.id, e.target.checked))}
                  />
                  <span className="muted">{d.date}</span>
                  <span className="grow">{rowLabel(d)}</span>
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
                disabled={busy || picked.size === 0}
                onClick={() =>
                  void run(() =>
                    linkOverlap(repo, {
                      chargeIds: [charge.id],
                      detailIds: [...picked],
                      prefer: rule.prefer,
                      ruleId: rule.id,
                    }),
                  ).then((ok) => {
                    if (!ok) return;
                    setChargeId(null);
                    setPicked(new Set());
                  })
                }
              >
                結びつける
              </button>
            </div>
            <Feedback result={result} />
          </>
        ) : (
          <p className="muted">左から請求を選んでください。</p>
        )}
      </div>
    </div>
  );
}
