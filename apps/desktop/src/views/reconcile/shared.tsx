import type { LedgerRow } from "@oiko/core";
import { yen } from "../../format";

export const PREFER_LABEL = { detail: "明細を集計に使う", charge: "請求を集計に使う" } as const;

export const rowLabel = (r: LedgerRow) => r.item || r.store || r.memo || "（内容なし）";

export function Line({ row }: { row: LedgerRow }) {
  return (
    <div className="line">
      <span className="muted">{row.date.slice(5)}</span>
      <span className="grow" title={`${row.store} ${row.item}`}>
        {rowLabel(row)}
      </span>
      <span className="amount">{yen(row.amount)}</span>
    </div>
  );
}
