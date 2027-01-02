import type { LedgerRow } from "@oiko/core";
import { useState } from "react";
import type { Run } from "../hooks/useAction";
import { useServices } from "../services";

/** お店と品目。押すと直せる。直しても、取り込み直しで重複したり戻ったりしない */
export function StoreCell({ row, run }: { row: LedgerRow; run: Run }) {
  const { repo } = useServices();
  const [draft, setDraft] = useState<{ store: string; item: string } | null>(null);
  const original = { store: row.originalStore ?? row.store, item: row.originalItem ?? row.item };
  const edited = row.originalStore !== null || row.originalItem !== null;
  const save = (value: { store: string; item: string }, message: string) =>
    void run(async () => {
      await repo.updateTransaction(row.id, value);
      return message;
    }).then((ok) => ok && setDraft(null));

  if (!draft)
    return (
      <button
        type="button"
        className="cell-button"
        title={
          edited
            ? `取り込んだときの内容: ${original.store}${original.item ? ` / ${original.item}` : ""}。押すと直せます`
            : "押すとお店と品目を直せます"
        }
        onClick={() => setDraft({ store: row.store, item: row.item })}
        data-testid="store-edit"
      >
        {row.store || (!row.item && <span className="muted">（お店なし）</span>)}
        {row.item && <span className="sub">{row.item}</span>}
        {edited && <span className="sub">修正済み</span>}
      </button>
    );
  return (
    <form
      className="cell-form"
      onSubmit={(e) => {
        e.preventDefault();
        const value = { store: draft.store.trim(), item: draft.item.trim() };
        if (value.store === row.store.trim() && value.item === row.item.trim()) setDraft(null);
        else save(value, "お店・品目を直しました。取り込み直しても、この内容のままです");
      }}
    >
      <input
        value={draft.store}
        placeholder="お店"
        aria-label="お店"
        onChange={(e) => setDraft({ ...draft, store: e.target.value })}
        data-testid="store-input"
      />
      <input
        value={draft.item}
        placeholder="品目"
        aria-label="品目"
        onChange={(e) => setDraft({ ...draft, item: e.target.value })}
        data-testid="item-input"
      />
      <button type="submit" className="primary" data-testid="store-save">
        保存
      </button>
      <button type="button" onClick={() => setDraft(null)}>
        取消
      </button>
      {edited && (
        <button
          type="button"
          onClick={() => save(original, "お店・品目を取り込んだときの内容に戻しました")}
          data-testid="store-reset"
        >
          元に戻す
        </button>
      )}
    </form>
  );
}
