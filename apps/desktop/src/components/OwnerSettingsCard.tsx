import { type OwnerSettings, ownerLabels, ownerResolver, SHARED, UNASSIGNED } from "@oiko/core";
import { useState } from "react";
import { ownerSettings, reportKey } from "../flows/report";
import { useRevision } from "../hooks/revision";
import { useData } from "../hooks/useData";
import { useServices } from "../services";
import { Feedback } from "./Feedback";

/** 週間レポートで、支出を「二人共通」と個人に振り分ける設定 */
export function OwnerSettingsCard({
  busy,
  run,
}: {
  busy: boolean;
  run: (task: () => Promise<unknown>) => Promise<boolean>;
}) {
  const { repo } = useServices();
  const { revision } = useRevision();
  const [names, setNames] = useState<string | null>(null);
  const state = useData(
    async () => ({
      settings: await ownerSettings(repo),
      categories: (await repo.listCategories()).filter((c) => c.kind === "expense"),
    }),
    [revision],
  );
  const s = state.data;
  if (!s) return <Feedback loadError={state.error} />;
  const { settings, categories } = s;
  const save = (next: OwnerSettings) => repo.setSetting(reportKey.owners, JSON.stringify(next));
  const ownerOf = ownerResolver(categories, settings);
  // 大カテゴリの直後に、その内訳を並べる
  const ordered = categories
    .filter((c) => c.parentId === null)
    .flatMap((c) => [c, ...categories.filter((x) => x.parentId === c.id)])
    .filter((c) => !c.hidden);
  /** この画面での指定を外したときの割り振り先 */
  const automatic = (id: number) => {
    const { [id]: _, ...assigned } = settings.assigned;
    return ownerResolver(categories, { ...settings, assigned })(id);
  };
  return (
    <div className="card settings" data-testid="report-owners">
      <h2>支出の割り振り</h2>
      <p className="hint">
        支出を「{SHARED}
        」と個人に分けて集計します。カテゴリの名前に「2人」「共通」か、ここで登録した名前が入っていれば自動で振り分けます。
      </p>
      <form
        className="setting"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const people = [...new Set((names ?? "").split(/[、,，\n]/).map((n) => n.trim()))].filter(
              Boolean,
            );
            if (people.some((p) => p === SHARED || p === UNASSIGNED))
              throw new Error(`「${SHARED}」「${UNASSIGNED}」は名前に使えません`);
            await save({ ...settings, people });
            setNames(null);
            return "名前を保存しました";
          });
        }}
      >
        <label htmlFor="report-people">個人の名前（カテゴリの名前と同じ書き方で、「、」で区切る）</label>
        <input
          id="report-people"
          autoComplete="off"
          placeholder="例: はなこ、たろう"
          value={names ?? settings.people.join("、")}
          onChange={(e) => setNames(e.target.value)}
        />
        <button type="submit" disabled={busy || names === null}>
          保存
        </button>
      </form>
      <details>
        <summary>
          カテゴリごとの割り振り（{UNASSIGNED}: {ordered.filter((c) => ownerOf(c.id) === UNASSIGNED).length}{" "}
          件）
        </summary>
        <p className="hint">大カテゴリで選ぶと、名前で決まらない内訳にも同じ割り振りを使います。</p>
        <table className="ledger">
          <tbody>
            {ordered.map((c) => (
              <tr key={c.id}>
                <td>{c.parentId === null ? <strong>{c.name}</strong> : `　${c.name}`}</td>
                <td>
                  <select
                    aria-label={`${c.name}の割り振り`}
                    disabled={busy}
                    value={
                      ownerLabels(settings).includes(settings.assigned[c.id] ?? "")
                        ? settings.assigned[c.id]
                        : ""
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      const { [c.id]: _, ...rest } = settings.assigned;
                      void run(() => save({ ...settings, assigned: v ? { ...rest, [c.id]: v } : rest }));
                    }}
                  >
                    <option value="">自動（{automatic(c.id)}）</option>
                    {ownerLabels(settings).map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
