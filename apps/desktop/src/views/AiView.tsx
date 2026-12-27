import { CLAUDE_MODELS } from "@oiko/adapter-claude";
import { useState } from "react";
import { errorMessage } from "../format";
import { AI_AUTO, AI_MODEL, aiSettings, classify } from "../importFlow";
import { deleteSecret, hasSecret, setSecret } from "../platform/secrets";
import { useRevision } from "../revision";
import { useServices } from "../services";
import { useData } from "../useData";

export function AiView() {
  const { repo } = useServices();
  const { revision, bump } = useRevision();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const state = useData(
    async () => ({
      ...(await aiSettings(repo)),
      hasKey: await hasSecret("claude"),
      rules: await repo.listCategoryRules(),
      categories: await repo.listCategories(),
      unknown: (await repo.listUnclassifiedStores()).length,
    }),
    [revision],
  );

  async function run(task: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      setMessage(await task());
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
    bump();
  }

  const s = state.data;
  const label = (id: number | null) => {
    if (id === null) return "（AI が判断できませんでした）";
    const c = s?.categories.find((x) => x.id === id);
    const parent = s?.categories.find((x) => x.id === c?.parentId);
    return parent ? `${parent.name} / ${c?.name}` : (c?.name ?? "");
  };

  return (
    <section>
      <h1>AI 分類</h1>
      <p className="hint">
        一度分類したお店は下の一覧に固定され、次からは AI を使わずに分類します。AI
        に聞くのは、初めて見るお店だけです。
        分類のために送るのはお店の名前・支出か収入か・カテゴリ名だけで、金額・日付・口座は送りません。個人名を含むことがある振込の明細も送りません。
      </p>
      {state.error && <p className="error">{state.error}</p>}
      {error && (
        <p className="error" data-testid="ai-error">
          {error}
        </p>
      )}
      {message && (
        <p className="notice" data-testid="ai-message">
          {message}
        </p>
      )}
      {s && (
        <>
          <div className="card settings">
            <h2>設定</h2>
            <form
              className="setting"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  if (!key.trim()) throw new Error("API キーを入力してください");
                  await setSecret("claude", key.trim());
                  setKey("");
                  return "API キーを Windows の資格情報マネージャーに保存しました";
                });
              }}
            >
              <label htmlFor="ai-key">Claude の API キー</label>
              <input
                id="ai-key"
                type="password"
                autoComplete="off"
                placeholder={s.hasKey ? "登録済み（変えるときだけ入力）" : "sk-ant-..."}
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
              <button type="submit" disabled={busy}>
                保存
              </button>
              {s.hasKey && (
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await deleteSecret("claude");
                      return "API キーを削除しました";
                    })
                  }
                >
                  削除
                </button>
              )}
            </form>
            <p className="hint">
              platform.claude.com で発行します。料金は Claude の月額プランとは別に、使った分だけかかります。
            </p>
            <div className="setting">
              <label htmlFor="ai-model">モデル</label>
              <select
                id="ai-model"
                value={s.model}
                onChange={(e) => {
                  const v = e.target.value;
                  void run(async () => {
                    await repo.setSetting(AI_MODEL, v);
                    return null;
                  });
                }}
              >
                {CLAUDE_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}（100 万トークンあたり 入力 ${m.input} / 出力 ${m.output}）
                  </option>
                ))}
              </select>
            </div>
            <label className="setting">
              <input
                type="checkbox"
                checked={s.auto}
                onChange={(e) => {
                  const v = e.target.checked ? "on" : "off";
                  void run(async () => {
                    await repo.setSetting(AI_AUTO, v);
                    return null;
                  });
                }}
              />
              取り込んだ後に自動で分類する
            </label>
            <button
              type="button"
              className="primary"
              disabled={busy || !s.hasKey}
              data-testid="ai-run"
              onClick={() =>
                void run(async () => {
                  const r = await classify(repo);
                  const held = r.withheld > 0 ? `。振込のお店 ${r.withheld} 件は送っていません` : "";
                  return `${r.categorized} 件の取引を分類しました（AI に聞いたお店 ${r.asked} 件、分類できた ${r.decided} 件${held}）`;
                })
              }
            >
              {busy ? "処理中…" : "未分類の取引を今すぐ分類する"}
            </button>
            <span className="muted" data-testid="ai-unknown">
              {" "}
              ルールのない未分類のお店: {s.unknown} 件
            </span>
          </div>
          <h2>固定した分類（{s.rules.length} 件）</h2>
          <p className="hint">
            分類を変えるには「取引一覧」でカテゴリを選び直します。ここで消すと、次に分類するときにもう一度判断します。
          </p>
          <table className="ledger" data-testid="rule-list">
            <thead>
              <tr>
                <th>お店</th>
                <th>種類</th>
                <th>カテゴリ</th>
                <th>決めた人</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {s.rules.map((r) => (
                <tr key={`${r.kind}|${r.storeKey}`}>
                  <td>{r.store}</td>
                  <td>{r.kind === "income" ? "収入" : "支出"}</td>
                  <td>{label(r.categoryId)}</td>
                  <td>{r.origin === "ai" ? "AI" : "あなた"}</td>
                  <td>
                    <button
                      type="button"
                      className="danger"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await repo.deleteCategoryRule(r.storeKey, r.kind);
                          return null;
                        })
                      }
                    >
                      消す
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
