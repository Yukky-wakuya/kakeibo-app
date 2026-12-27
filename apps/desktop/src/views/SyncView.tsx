import { SITES, type Site } from "@oiko/adapter-rakuten-web";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { errorMessage } from "../format";
import { deleteSecret, hasSecret, setSecret } from "../platform/secrets";
import { useRevision } from "../revision";
import { useServices } from "../services";
import { syncKey, syncSite, useSyncRunning } from "../sync";
import { useData } from "../useData";

function SiteCard({ site }: { site: Site }) {
  const { repo } = useServices();
  const { revision, bump } = useRevision();
  const running = useSyncRunning();
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const state = useData(
    async () => ({
      saved: await hasSecret(site.id),
      auto: (await repo.getSetting(syncKey.auto(site.id))) === "on",
      success: await repo.getSetting(syncKey.lastSuccess(site.id)),
      problem: await repo.getSetting(syncKey.problem(site.id)),
      blocked: await repo.getSetting(syncKey.blocked(site.id)),
    }),
    [revision, running === null],
  );
  const run = (task: () => Promise<unknown>) => {
    setError(null);
    void task()
      .catch((e: unknown) => setError(errorMessage(e)))
      .then(bump);
  };
  const s = state.data;
  if (!s) return state.error ? <p className="error">{state.error}</p> : null;
  const mine = running?.id === site.id;
  return (
    <div className="card settings" data-testid={`sync-${site.id}`}>
      <h2>{site.name}</h2>
      <form
        className="setting"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            if (!user.trim() || !password) throw new Error("ユーザ ID とパスワードを入力してください");
            await setSecret(site.id, JSON.stringify({ user: user.trim(), password }));
            await repo.setSetting(syncKey.blocked(site.id), "");
            setUser("");
            setPassword("");
          });
        }}
      >
        <input
          type="text"
          aria-label={`${site.name}のユーザ ID`}
          autoComplete="off"
          placeholder={s.saved ? "登録済み（変えるときだけ入力）" : "ユーザ ID"}
          value={user}
          onChange={(e) => setUser(e.target.value)}
        />
        <input
          type="password"
          aria-label={`${site.name}のログインパスワード`}
          autoComplete="off"
          placeholder="ログインパスワード"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button type="submit">保存</button>
        {s.saved && (
          <button type="button" className="danger" onClick={() => run(() => deleteSecret(site.id))}>
            削除
          </button>
        )}
      </form>
      <label className="setting">
        <input
          type="checkbox"
          checked={s.auto}
          disabled={!s.saved}
          onChange={(e) => {
            const v = e.target.checked ? "on" : "off";
            run(() => repo.setSetting(syncKey.auto(site.id), v));
          }}
        />
        毎日 1 回、自動で取得する
      </label>
      <button
        type="button"
        className="primary"
        disabled={running !== null}
        onClick={() => run(() => syncSite(repo, site.id, true))}
      >
        画面を開いて取得
      </button>
      {mine && <p className="notice">{running.message}</p>}
      {error && <p className="error">{error}</p>}
      {!mine && s.problem && (
        <p className="error">
          前回は取得できませんでした: {s.problem}
          {s.blocked && "（自動の取得は止めています）"}
        </p>
      )}
      <p className="muted">最後に取得できた日時: {s.success ?? "まだありません"}</p>
    </div>
  );
}

export function SyncView() {
  const [tick, setTick] = useState(0);
  const autostart = useData(() => invoke<boolean>("plugin:autostart|is_enabled"), [tick]);
  const [error, setError] = useState<string | null>(null);
  return (
    <section>
      <h1>自動取得</h1>
      <p className="hint">
        楽天のサイトを Oiko の中の専用の窓で開き、CSV をダウンロードして取り込みます。Oiko
        を起動したとき、その日まだ取得していなければ自動で始まります。ワンタイムキーや合言葉などの追加の認証は自動では行いません。
        止まったときは「画面を開いて取得」を押し、画面で認証してください。続きは自動で進みます。
      </p>
      <p className="hint">
        ログイン情報は、この PC の Windows の資格情報マネージャーにだけ保存します。AI
        には送りません。自動で押すのは「ログイン」「明細」「CSV
        ダウンロード」だけです。暗証番号など、振込に使う情報は入力しないでください。
      </p>
      {SITES.map((s) => (
        <SiteCard key={s.id} site={s} />
      ))}
      <label className="setting">
        <input
          type="checkbox"
          checked={autostart.data ?? false}
          onChange={(e) => {
            setError(null);
            invoke(`plugin:autostart|${e.target.checked ? "enable" : "disable"}`)
              .catch((err: unknown) => setError(errorMessage(err)))
              .then(() => setTick((t) => t + 1));
          }}
        />
        Windows にサインインしたら Oiko を起動する（毎日の取得を忘れないため）
      </label>
      {(error ?? autostart.error) && <p className="error">{error ?? autostart.error}</p>}
    </section>
  );
}
