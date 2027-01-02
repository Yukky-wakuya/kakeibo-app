import type { LedgerRow } from "@oiko/core";
import { useState } from "react";
import type { Run } from "../hooks/useAction";
import { useServices } from "../services";

/** 取引の日付。押すと直せる。取り込みの同一判定は元のデータで行うので、直しても重複しない */
export function DateCell({ row, run }: { row: LedgerRow; run: Run }) {
  const { repo } = useServices();
  const [draft, setDraft] = useState<string | null>(null);
  const save = (date: string) =>
    void run(async () => {
      await repo.updateTransaction(row.id, { date });
      return date === (row.originalDate ?? row.date)
        ? `元の日付（${date}）に戻しました`
        : `日付を ${row.date} から ${date} に直しました。取り込み直しても、この日付のままです`;
    }).then((ok) => ok && setDraft(null));

  if (draft === null)
    return (
      <button
        type="button"
        className="date-button"
        title={
          row.originalDate
            ? `取り込んだときの日付: ${row.originalDate}。押すと直せます`
            : "押すと日付を直せます"
        }
        onClick={() => setDraft(row.date)}
        data-testid="date-edit"
      >
        {row.date}
        {row.originalDate && <span className="sub"> 修正済み</span>}
      </button>
    );
  return (
    <form
      className="date-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (draft === row.date) setDraft(null);
        else save(draft);
      }}
    >
      <input
        type="date"
        required
        value={draft}
        aria-label="取引の日付"
        onChange={(e) => setDraft(e.target.value)}
        data-testid="date-input"
      />
      <button type="submit" className="primary" data-testid="date-save">
        保存
      </button>
      <button type="button" onClick={() => setDraft(null)}>
        取消
      </button>
      {row.originalDate && (
        <button type="button" onClick={() => save(row.originalDate as string)} data-testid="date-reset">
          {row.originalDate} に戻す
        </button>
      )}
    </form>
  );
}
