import {
  extractVerifier,
  type PushPlan,
  planPush,
  pullFromZaim,
  pushCandidates,
  pushToZaim,
  ZaimApiClient,
} from "@oiko/adapter-zaim-api";
import { ask } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { errorMessage, yen } from "../format";
import {
  deleteZaimSettings,
  loadZaimSettings,
  openInBrowser,
  saveZaimSettings,
  tauriHttp,
  type ZaimSettings,
} from "../platform/zaimPlatform";
import { useRevision } from "../revision";
import { useServices } from "../services";

const today = () => new Date().toISOString().slice(0, 10);
const monthsAgo = (n: number) => {
  const d = new Date();
  d.setMonth(d.getMonth() - n, 1);
  return d.toISOString().slice(0, 10);
};

function DateRange(props: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  return (
    <span className="toolbar">
      <input type="date" value={props.from} onChange={(e) => props.onChange(e.target.value, props.to)} />〜
      <input type="date" value={props.to} onChange={(e) => props.onChange(props.from, e.target.value)} />
    </span>
  );
}

export function ZaimView() {
  const { repo } = useServices();
  const { bump } = useRevision();
  const [settings, setSettings] = useState<ZaimSettings | null | undefined>(undefined);
  const [form, setForm] = useState({ consumerKey: "", consumerSecret: "", callback: "oob" });
  const [verifierInput, setVerifierInput] = useState("");
  const [user, setUser] = useState<string | null>(null);
  const [pull, setPull] = useState({ from: monthsAgo(2), to: today() });
  const [push, setPush] = useState({ from: monthsAgo(1), to: today() });
  const [plans, setPlans] = useState<PushPlan[] | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadZaimSettings().then(
      (s) => {
        setSettings(s);
        if (s)
          setForm({ consumerKey: s.consumerKey, consumerSecret: s.consumerSecret, callback: s.callback });
      },
      (e: unknown) => {
        setSettings(null);
        setError(`資格情報を読めませんでした: ${errorMessage(e)}`);
      },
    );
  }, []);

  const client = (s: ZaimSettings, withAccess = true) =>
    new ZaimApiClient(tauriHttp, {
      consumerKey: s.consumerKey,
      consumerSecret: s.consumerSecret,
      ...(withAccess && s.access ? { token: s.access.token, tokenSecret: s.access.tokenSecret } : {}),
    });

  const run = async (label: string, f: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    setMessage(null);
    try {
      await f();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const store = async (s: ZaimSettings) => {
    await saveZaimSettings(s);
    setSettings(s);
  };

  const connected = Boolean(settings?.access);

  // 接続済みなら利用者名を 1 度だけ確かめる（トークンが変わったときだけ再確認）
  const accessToken = settings?.access?.token;
  // biome-ignore lint/correctness/useExhaustiveDependencies: トークンが変わったときだけ確かめる
  useEffect(() => {
    if (!settings?.access) return;
    let alive = true;
    client(settings)
      .verifyUser()
      .then(
        (u) => alive && setUser(u.name),
        (e: unknown) => alive && setError(errorMessage(e)),
      );
    return () => {
      alive = false;
    };
  }, [accessToken]);

  return (
    <section>
      <h1>Zaim 連携</h1>
      <p className="hint">
        Zaim の API で記録を取り込んだり、銀行・カードから取り込んだ明細を Zaim
        に記録したりします。キーとトークンは Windows の資格情報マネージャーにだけ保存されます。
      </p>
      {error && <p className="error">{error}</p>}
      {message && <p className="notice">{message}</p>}
      {busy && <p className="muted">{busy}…</p>}

      <div className="card">
        <h2>1. アプリの登録情報</h2>
        <p className="muted">
          Zaim Developers でアプリを登録し、コンシューマキーとシークレットを入力してください。{" "}
          <button type="button" className="link" onClick={() => void openInBrowser("https://dev.zaim.net/")}>
            Zaim Developers を開く
          </button>
        </p>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void run("保存中", () =>
              store({
                ...form,
                consumerKey: form.consumerKey.trim(),
                consumerSecret: form.consumerSecret.trim(),
              }),
            ).then(() => setMessage("保存しました。"));
          }}
        >
          <label>
            コンシューマキー
            <input
              value={form.consumerKey}
              onChange={(e) => setForm({ ...form, consumerKey: e.target.value })}
            />
          </label>
          <label>
            コンシューマシークレット
            <input
              type="password"
              value={form.consumerSecret}
              onChange={(e) => setForm({ ...form, consumerSecret: e.target.value })}
            />
          </label>
          <label>
            コールバック URL（アプリ登録で設定したもの。なければ oob）
            <input value={form.callback} onChange={(e) => setForm({ ...form, callback: e.target.value })} />
          </label>
          <div className="toolbar">
            <button
              type="submit"
              className="primary"
              disabled={!form.consumerKey.trim() || !form.consumerSecret.trim()}
            >
              保存
            </button>
            {settings && (
              <button
                type="button"
                className="danger"
                onClick={() =>
                  void run("削除中", async () => {
                    await deleteZaimSettings();
                    setSettings(null);
                    setUser(null);
                    setForm({ consumerKey: "", consumerSecret: "", callback: "oob" });
                  })
                }
              >
                キーとトークンをすべて削除
              </button>
            )}
          </div>
        </form>
      </div>

      {settings && (
        <div className="card">
          <h2>2. 接続</h2>
          {connected ? (
            <div className="toolbar">
              <span>接続済み{user ? `（${user}）` : ""}</span>
              <button
                type="button"
                onClick={() =>
                  void run("解除中", async () => {
                    const { access: _a, pending: _p, ...rest } = settings;
                    await store(rest);
                    setUser(null);
                  })
                }
              >
                接続を解除
              </button>
            </div>
          ) : (
            <>
              <p className="muted">
                ブラウザで Oiko のアクセスを許可したあと、表示されたページの URL（または oauth_verifier
                の値）を下に貼り付けてください。
              </p>
              <div className="toolbar">
                <button
                  type="button"
                  className="primary"
                  onClick={() =>
                    void run("許可画面を準備中", async () => {
                      const c = client(settings, false);
                      const pending = await c.requestToken(settings.callback || "oob");
                      await store({ ...settings, pending });
                      await openInBrowser(c.authorizeUrl(pending.token));
                    })
                  }
                >
                  Zaim で許可する（ブラウザが開きます）
                </button>
              </div>
              {settings.pending && (
                <form
                  className="inline"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run("接続中", async () => {
                      const verifier = extractVerifier(verifierInput);
                      if (!verifier || !settings.pending)
                        throw new Error("oauth_verifier を読み取れませんでした");
                      const access = await client(settings, false).accessToken(settings.pending, verifier);
                      const { pending: _p, ...rest } = settings;
                      await store({ ...rest, access });
                      setVerifierInput("");
                      setMessage("Zaim に接続しました。");
                    });
                  }}
                >
                  <input
                    placeholder="許可後の URL または oauth_verifier"
                    value={verifierInput}
                    onChange={(e) => setVerifierInput(e.target.value)}
                  />
                  <button type="submit" disabled={!verifierInput.trim()}>
                    接続
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      )}

      {settings?.access && (
        <>
          <div className="card">
            <h2>3. Zaim から取り込む</h2>
            <div className="toolbar">
              <DateRange from={pull.from} to={pull.to} onChange={(from, to) => setPull({ from, to })} />
              <button
                type="button"
                className="primary"
                disabled={busy !== null}
                onClick={() =>
                  void run("取り込み中", async () => {
                    const r = await pullFromZaim(client(settings), repo, {
                      startDate: pull.from,
                      endDate: pull.to,
                    });
                    setMessage(`Zaim から取り込みました: 新規 ${r.newCount} 件 / 既存 ${r.existingCount} 件`);
                    bump();
                  })
                }
              >
                取り込む
              </button>
            </div>
            <p className="muted">
              同じ期間を何度取り込んでも二重になりません。Zaim の CSV
              から取り込んだ記録と重なる場合は「重複・振替」で片方だけを数えられます。
            </p>
          </div>

          <div className="card">
            <h2>4. Zaim に記録する（書き戻し）</h2>
            <p className="muted">
              Zaim 以外（銀行・カードの CSV
              など）から取り込んだ支出・収入のうち、集計に入っていて、まだ記録していないものが対象です。カテゴリ・内訳・口座は名前で
              Zaim の項目に対応付けます。
            </p>
            <div className="toolbar">
              <DateRange from={push.from} to={push.to} onChange={(from, to) => setPush({ from, to })} />
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void run("対象を確認中", async () => {
                    const rows = await pushCandidates(repo, push);
                    const p = planPush(rows, await client(settings).masters());
                    setPlans(p);
                    setChecked(new Set(p.filter((x) => x.params).map((x) => x.row.id)));
                  })
                }
              >
                対象を確認
              </button>
              {plans && plans.length > 0 && (
                <button
                  type="button"
                  className="primary"
                  disabled={checked.size === 0 || busy !== null}
                  onClick={() =>
                    void run("Zaim に記録中", async () => {
                      const ok = await ask(`${checked.size} 件を Zaim に記録します。よろしいですか？`, {
                        title: "Zaim に記録",
                        kind: "warning",
                      });
                      if (!ok) return;
                      const chosen = (plans ?? []).filter((p) => checked.has(p.row.id));
                      const outcome = await pushToZaim(client(settings), repo, chosen, (n) =>
                        setBusy(`Zaim に記録中（${n}/${chosen.length}）`),
                      );
                      setPlans(null);
                      bump();
                      if (outcome.error)
                        throw new Error(
                          `${outcome.pushed} 件を記録したところで止まりました: ${outcome.error}`,
                        );
                      setMessage(`${outcome.pushed} 件を Zaim に記録しました。`);
                    })
                  }
                >
                  選んだ {checked.size} 件を Zaim に記録
                </button>
              )}
            </div>
            {plans && plans.length === 0 && <p className="muted">対象の取引はありません。</p>}
            {plans && plans.length > 0 && (
              <table className="ledger">
                <thead>
                  <tr>
                    <th />
                    <th>日付</th>
                    <th>お店・品目</th>
                    <th className="amount">金額</th>
                    <th>Zaim での記録先</th>
                  </tr>
                </thead>
                <tbody>
                  {plans.map((p) => (
                    <tr key={p.row.id} className={p.params ? "" : "excluded"}>
                      <td className="center">
                        <input
                          type="checkbox"
                          disabled={!p.params}
                          checked={checked.has(p.row.id)}
                          onChange={(e) => {
                            const next = new Set(checked);
                            if (e.target.checked) next.add(p.row.id);
                            else next.delete(p.row.id);
                            setChecked(next);
                          }}
                        />
                      </td>
                      <td className="date">{p.row.date}</td>
                      <td className="store">
                        <div>{p.row.store}</div>
                        {p.row.item && <div className="sub">{p.row.item}</div>}
                      </td>
                      <td className="amount">{yen(p.row.amount)}</td>
                      <td>
                        {p.problem ? (
                          <span className="badge warn">{p.problem}</span>
                        ) : (
                          <span>
                            {p.mapped.category}
                            {p.mapped.genre && ` / ${p.mapped.genre}`}
                            <span className="muted"> ・{p.mapped.account ?? "口座なし"}</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
      {settings === undefined && <p className="muted">読み込み中…</p>}
    </section>
  );
}
