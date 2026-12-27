import type { BudgetStatus } from "@oiko/core";
import { yen } from "../format";

/** 予算ごとの使った額と残り */
export function BudgetList({ items }: { items: BudgetStatus[] }) {
  return (
    <ul className="budget-list" data-testid="budget-list">
      {items.map((b) => {
        const over = b.rest < 0;
        const percent = Math.round((b.spent / b.budget) * 100);
        return (
          <li key={b.categoryId} title={`${b.name}: 予算の ${percent}% を使用`}>
            <div className="budget-row">
              <span>{b.name}</span>
              <span className={over ? "over" : ""}>
                {over ? `⚠ ${yen(-b.rest)} 超過` : `残り ${yen(b.rest)}`}
              </span>
            </div>
            <div className={over ? "budget-meter over" : "budget-meter"} aria-hidden="true">
              <i style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
            </div>
            <div className="budget-row muted">
              <span>
                {yen(b.spent)} / {yen(b.budget)}
              </span>
              <span>{percent}%</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
