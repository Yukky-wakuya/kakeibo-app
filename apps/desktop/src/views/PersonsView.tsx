import type { NewPersonRule, RuleField, RuleMatch } from "@oiko/core";
import { useState } from "react";
import { errorMessage, FIELD_LABEL, MATCH_LABEL } from "../format";
import { useRevision } from "../revision";
import { useServices } from "../services";
import { useData } from "../useData";

const EMPTY_RULE = { field: "tag" as RuleField, match: "exact" as RuleMatch, pattern: "", personId: 0 };

export function PersonsView() {
  const { repo } = useServices();
  const { revision, bump } = useRevision();
  const data = useData(
    async () => ({
      persons: await repo.listPersons(),
      rules: await repo.listPersonRules(),
      accounts: await repo.listAccounts(),
      categories: await repo.listCategories(),
    }),
    [revision],
  );
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [rule, setRule] = useState(EMPTY_RULE);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const run = async (f: () => Promise<unknown>) => {
    try {
      setError(null);
      await f();
      bump();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const persons = data.data?.persons ?? [];
  const rules = data.data?.rules ?? [];
  const personName = (id: number) => persons.find((p) => p.id === id)?.name ?? "?";
  const suggestions =
    rule.field === "account"
      ? (data.data?.accounts.map((a) => a.name) ?? [])
      : rule.field === "category"
        ? (data.data?.categories.filter((c) => c.parentId === null).map((c) => c.name) ?? [])
        : rule.field === "subcategory"
          ? (data.data?.categories.filter((c) => c.parentId !== null).map((c) => c.name) ?? [])
          : [];

  const move = (index: number, delta: number) => {
    const ids = rules.map((r) => r.id);
    const j = index + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j] as number, ids[index] as number];
    void run(() => repo.reorderPersonRules(ids));
  };

  return (
    <section>
      <h1>負担者・ルール</h1>
      {error && <p className="error">{error}</p>}
      {notice && <p className="notice">{notice}</p>}
      <div className="grid two">
        <div className="card">
          <h2>負担者</h2>
          <p className="hint">
            「誰のための支出か」をカテゴリとは別に記録します（例: ゆうき・あずちゃん・2人）。
          </p>
          <ul className="list">
            {persons.map((p) => (
              <li key={p.id}>
                {editing?.id === p.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(() => repo.renamePerson(p.id, editing.name)).then(() => setEditing(null));
                    }}
                  >
                    <input
                      value={editing.name}
                      onChange={(e) => setEditing({ id: p.id, name: e.target.value })}
                    />
                    <button type="submit">保存</button>
                    <button type="button" onClick={() => setEditing(null)}>
                      取消
                    </button>
                  </form>
                ) : (
                  <>
                    <span className="grow">{p.name}</span>
                    <button type="button" onClick={() => setEditing({ id: p.id, name: p.name })}>
                      名前変更
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => void run(() => repo.deletePerson(p.id))}
                    >
                      削除
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => repo.createPerson(newName)).then(() => setNewName(""));
            }}
          >
            <input
              placeholder="新しい負担者の名前"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <button type="submit" disabled={!newName.trim()}>
              追加
            </button>
          </form>
        </div>

        <div className="card">
          <h2>負担者ルール</h2>
          <p className="hint">
            上から順に判定し、最初に当てはまったルールの負担者を付けます。一覧で手動変更した取引には適用しません。
            例: 「お店 が Suica（携帯決済） を含む → あずちゃん」「口座 が モバイルSuica と一致 → ゆうき」。
          </p>
          <ol className="list rules">
            {rules.map((r, i) => (
              <li key={r.id}>
                <span className="grow">
                  {FIELD_LABEL[r.field]} が「{r.pattern}」{MATCH_LABEL[r.match]} →{" "}
                  <strong>{personName(r.personId)}</strong>
                </span>
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} title="優先度を上げる">
                  ↑
                </button>
                <button
                  type="button"
                  onClick={() => move(i, 1)}
                  disabled={i === rules.length - 1}
                  title="優先度を下げる"
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="danger"
                  onClick={() => void run(() => repo.deletePersonRule(r.id))}
                >
                  削除
                </button>
              </li>
            ))}
          </ol>
          {persons.length === 0 ? (
            <p className="muted">先に負担者を追加してください。</p>
          ) : (
            <form
              className="rule-form"
              onSubmit={(e) => {
                e.preventDefault();
                const r: NewPersonRule = { ...rule, personId: rule.personId || (persons[0]?.id as number) };
                void run(async () => {
                  await repo.createPersonRule(r);
                  setNotice("ルールを追加し、取引に適用しました。");
                }).then(() => setRule({ ...EMPTY_RULE, field: rule.field, match: rule.match }));
              }}
            >
              <select
                value={rule.field}
                onChange={(e) => setRule({ ...rule, field: e.target.value as RuleField })}
              >
                {Object.entries(FIELD_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <span>が</span>
              <input
                list="rule-suggestions"
                placeholder={rule.field === "tag" ? "タグ名（# なし）" : "文字列"}
                value={rule.pattern}
                onChange={(e) => setRule({ ...rule, pattern: e.target.value })}
              />
              <datalist id="rule-suggestions">
                {[...new Set(suggestions)].map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              <select
                value={rule.match}
                onChange={(e) => setRule({ ...rule, match: e.target.value as RuleMatch })}
              >
                {Object.entries(MATCH_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <span>→</span>
              <select
                value={rule.personId || (persons[0]?.id ?? 0)}
                onChange={(e) => setRule({ ...rule, personId: Number(e.target.value) })}
              >
                {persons.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button type="submit" disabled={!rule.pattern.trim()}>
                ルールを追加
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
