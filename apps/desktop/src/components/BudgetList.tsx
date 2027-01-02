import type { AmountByKey, BudgetStatus } from "@oiko/core";
import { useState } from "react";
import { yen } from "../format";

export interface BudgetItem extends BudgetStatus {
  icon: string | null;
  /** 内訳ごとの支出。name は内訳の名前 */
  details: (AmountByKey & { name: string })[];
}

/** 予算ごとの使った額と残り。押すと内訳が開き、その取引の修正へ移れる。compact なら 1 件を 1 行で出す */
export function BudgetList({
  items,
  compact,
  onEdit,
}: {
  items: BudgetItem[];
  compact: boolean;
  onEdit: (categoryId: number) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ul className={compact ? "budget-list compact" : "budget-list"} data-testid="budget-list">
      {items.map((b) => {
        const over = b.rest < 0;
        const percent = Math.round((b.spent / b.budget) * 100);
        const expanded = open === b.categoryId;
        return (
          <li key={b.categoryId}>
            <button
              type="button"
              className="budget-item"
              aria-expanded={expanded}
              title={`${b.name}: 予算の ${percent}% を使用。押すと内訳を${expanded ? "閉じます" : "開きます"}`}
              onClick={() => setOpen(expanded ? null : b.categoryId)}
            >
              <span className="budget-row">
                <span>
                  <span className="budget-arrow">{expanded ? "▾" : "▸"}</span>
                  {b.icon && `${b.icon} `}
                  {b.name}
                </span>
                <span className={over ? "over" : ""}>
                  {over ? `⚠ ${yen(-b.rest)} 超過` : `残り ${yen(b.rest)}`}
                </span>
              </span>
              <span className={over ? "budget-meter over" : "budget-meter"} aria-hidden="true">
                <i style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
              </span>
              {!compact && (
                <span className="budget-row muted">
                  <span>
                    {yen(b.spent)} / {yen(b.budget)}
                  </span>
                  <span>{percent}%</span>
                </span>
              )}
            </button>
            {expanded && (
              <div className="budget-details" data-testid="budget-details">
                {b.details.length === 0 && <p className="muted">この月の支出はありません。</p>}
                {b.details.map((d) => (
                  <div key={d.id} className="budget-row">
                    <span>{d.name}</span>
                    <span>
                      {yen(d.amount)}
                      {d.id !== null && d.id !== b.categoryId && (
                        <button type="button" className="link" onClick={() => onEdit(d.id as number)}>
                          修正
                        </button>
                      )}
                    </span>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => onEdit(b.categoryId)}
                  data-testid="budget-edit-transactions"
                >
                  「{b.name}」の取引を修正
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
