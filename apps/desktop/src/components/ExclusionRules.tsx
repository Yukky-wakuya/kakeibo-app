import type { Category, ClassifiableKind, ExclusionRule } from "@oiko/core";
import { useState } from "react";
import { KIND_LABEL } from "../format";
import { useRevision } from "../hooks/revision";
import type { Run } from "../hooks/useAction";
import { useData } from "../hooks/useData";
import { useServices } from "../services";
import { CategoryOptions } from "./CategorySelect";
import { Feedback } from "./Feedback";

const EMPTY = { kind: null, categoryId: null, accountId: null, storePattern: "" } as const;
type Draft = Omit<ExclusionRule, "id" | "applied">;

/** 当てはまる取引を、これからの取り込みも含めていつも集計から外すルール */
export function ExclusionRules({ categories, run }: { categories: Category[]; run: Run }) {
  const { repo } = useServices();
  const { revision } = useRevision();
  const data = useData(
    async () => ({ accounts: await repo.listAccounts(), rules: await repo.listExclusionRules() }),
    [revision],
  );
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const rules = data.data?.rules ?? [];
  const accounts = data.data?.accounts ?? [];

  const categoryLabel = (id: number) => {
    const c = categories.find((x) => x.id === id);
    const parent = categories.find((x) => x.id === c?.parentId);
    return `${parent ? `${parent.name} / ` : ""}${c?.name ?? "?"}`;
  };
  const describe = (r: Draft) =>
    [
      r.kind && `種類が「${KIND_LABEL[r.kind]}」`,
      r.categoryId !== null && `カテゴリが「${categoryLabel(r.categoryId)}」`,
      r.accountId !== null && `口座が「${accounts.find((a) => a.id === r.accountId)?.name ?? "?"}」`,
      r.storePattern && `お店に「${r.storePattern}」を含む`,
    ]
      .filter(Boolean)
      .join("・");
  const empty = !describe(draft);

  return (
    <details className="card transfer-rules" data-testid="exclusion-rules">
      <summary>除外ルール（{rules.length} 件）</summary>
      <p className="muted">
        当てはまる取引を、これから取り込むものも含めて、いつも集計から外します。条件を組み合わせると、すべてに当てはまる取引だけが対象です。ルールを消すと集計に戻ります。口座の残高には影響しません。
      </p>
      <Feedback loadError={data.error} />
      <ul className="list">
        {rules.map((r) => (
          <li key={r.id}>
            <span className="grow">
              {describe(r)}
              <span className="muted"> 該当 {r.applied} 件</span>
            </span>
            <button
              type="button"
              className="danger"
              onClick={() => void run(() => repo.deleteExclusionRule(r.id))}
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
          void run(async () => {
            const id = await repo.createExclusionRule(draft);
            const applied = (await repo.listExclusionRules()).find((r) => r.id === id)?.applied ?? 0;
            return `除外ルールを追加しました（いまの取引では ${applied} 件が当てはまります）`;
          }).then((ok) => ok && setDraft(EMPTY));
        }}
      >
        <select
          value={draft.kind ?? ""}
          aria-label="除外する種類"
          data-testid="exclusion-kind"
          onChange={(e) =>
            setDraft({
              ...draft,
              kind: (e.target.value || null) as ClassifiableKind | null,
              categoryId: null,
            })
          }
        >
          <option value="">支出と収入</option>
          <option value="payment">支出だけ</option>
          <option value="income">収入だけ</option>
        </select>
        <select
          value={draft.categoryId ?? ""}
          aria-label="除外するカテゴリ"
          data-testid="exclusion-category"
          onChange={(e) => setDraft({ ...draft, categoryId: Number(e.target.value) || null })}
        >
          <option value="">すべてのカテゴリ</option>
          {(["expense", "income"] as const)
            .filter((kind) => !draft.kind || (kind === "expense") === (draft.kind === "payment"))
            .map((kind) => (
              <CategoryOptions key={kind} categories={categories} kind={kind} value={draft.categoryId} />
            ))}
        </select>
        <select
          value={draft.accountId ?? ""}
          aria-label="除外する口座"
          data-testid="exclusion-account"
          onChange={(e) => setDraft({ ...draft, accountId: Number(e.target.value) || null })}
        >
          <option value="">すべての口座</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <input
          placeholder="お店に含まれる文字（空ならすべて）"
          value={draft.storePattern}
          onChange={(e) => setDraft({ ...draft, storePattern: e.target.value })}
          data-testid="exclusion-store"
        />
        <button type="submit" disabled={empty} data-testid="exclusion-add">
          追加
        </button>
      </form>
    </details>
  );
}
