import { SITES, type Site } from "@oiko/adapter-rakuten-web";
import { SHOPS, type Shop } from "@oiko/adapter-shop-web";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { Feedback } from "../components/Feedback";
import { syncKey, syncSite, useSyncRunning } from "../flows/sync";
import { errorMessage } from "../format";
import { useRevision } from "../hooks/revision";
import { useAction } from "../hooks/useAction";
import { useData } from "../hooks/useData";
import { deleteSecret, hasSecret, passphraseQuestions, savePassphrase, setSecret } from "../platform/secrets";
import { useServices } from "../services";

const EMPTY_ANSWER = { question: "", answer: "" };

/** 楽天銀行の合言葉認証の登録。答えは画面に読み出せないため、足すか置き換えるかだけができる */
function PassphraseForm({ run }: { run: (task: () => Promise<unknown>) => Promise<boolean> }) {
  const { repo } = useServices();
  const { revision } = useRevision();
  const questions = useData(passphraseQuestions, [revision]);
  const [branch, setBranch] = useState("");
  const [account, setAccount] = useState("");
  const [answers, setAnswers] = useState([EMPTY_ANSWER]);
  const saved = questions.data ?? null;
  const keep = saved ? "登録済み（変えるときだけ入力）" : undefined;
  const edit = (index: number, patch: Partial<typeof EMPTY_ANSWER>) =>
    setAnswers(answers.map((a, i) => (i === index ? { ...a, ...patch } : a)));
  return (
    <details className="passphrase" data-testid="passphrase">
      <summary>合言葉認証（{saved ? `質問 ${saved.length} 件を登録済み` : "未登録"}）</summary>
      <p className="hint">
        ログインの途中で合言葉を聞かれたときだけ、登録した答えを自動で入れます。聞かれなければ何もしません。送るのは
        1 回の取得で 1
        度だけで、登録のない質問なら止まって質問の文を表示します。質問は、楽天銀行の画面の文のとおりに入力してください。
      </p>
      <Feedback loadError={questions.error} />
      {saved && <p>登録済みの質問: {saved.join("、")}</p>}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const filled = answers.filter((a) => a.question.trim() || a.answer.trim());
            await savePassphrase(
              branch.trim(),
              account.trim(),
              filled.map((a) => [a.question.trim(), a.answer.trim()]),
            );
            await repo.setSetting(syncKey.blocked("rakuten-bank"), "");
            return "合言葉を Windows の資格情報マネージャーに保存しました";
          }).then((ok) => {
            if (!ok) return;
            setBranch("");
            setAccount("");
            setAnswers([EMPTY_ANSWER]);
          });
        }}
      >
        <label>
          支店番号（半角数字 3 桁）
          <input
            inputMode="numeric"
            autoComplete="off"
            placeholder={keep}
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
          />
        </label>
        <label>
          口座番号（半角数字 7 桁）
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            placeholder={keep}
            value={account}
            onChange={(e) => setAccount(e.target.value)}
          />
        </label>
        {answers.map((a, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 並べ替えも途中の削除もしない
          <div key={i} className="setting">
            <input
              aria-label={`質問 ${i + 1}`}
              autoComplete="off"
              placeholder="質問（画面の文のとおり）"
              value={a.question}
              onChange={(e) => edit(i, { question: e.target.value })}
            />
            {/* type="password" にすると日本語入力（IME）が切れ、ひらがなを打てない */}
            <input
              type="text"
              aria-label={`合言葉 ${i + 1}`}
              autoComplete="off"
              spellCheck={false}
              placeholder="合言葉（全角ひらがな）"
              value={a.answer}
              onChange={(e) => edit(i, { answer: e.target.value })}
            />
          </div>
        ))}
        <div className="toolbar">
          <button type="button" onClick={() => setAnswers([...answers, EMPTY_ANSWER])}>
            質問を増やす
          </button>
          <button type="submit" className="primary">
            保存
          </button>
          {saved && (
            <button
              type="button"
              className="danger"
              onClick={() => void run(() => deleteSecret("rakuten-bank-passphrase"))}
            >
              すべて削除
            </button>
          )}
        </div>
      </form>
    </details>
  );
}

function ShopCard({ shop }: { shop: Shop }) {
  const { repo } = useServices();
  const { revision } = useRevision();
  const { result, run } = useAction();
  const running = useSyncRunning();
  const state = useData(
    async () => ({
      auto: (await repo.getSetting(syncKey.auto(shop.id))) === "on",
      success: await repo.getSetting(syncKey.lastSuccess(shop.id)),
      problem: await repo.getSetting(syncKey.problem(shop.id)),
    }),
    [revision, running === null],
  );
  const s = state.data;
  if (!s) return <Feedback loadError={state.error} />;
  const mine = running?.id === shop.id;
  return (
    <div className="card settings" data-testid={`sync-${shop.id}`}>
      <h2>{shop.name}の購入履歴</h2>
      <button
        type="button"
        className="primary"
        disabled={running !== null}
        onClick={() => void run(() => syncSite(repo, shop.id, true))}
      >
        画面を開いて取得
      </button>
      <label className="setting">
        <input
          type="checkbox"
          checked={s.auto}
          onChange={(e) => {
            const v = e.target.checked ? "on" : "off";
            void run(async () => {
              await repo.setSetting(syncKey.auto(shop.id), v);
            });
          }}
        />
        毎日 1 回、自動で取得する（前のログインが残っている間だけ）
      </label>
      {mine && <p className="notice">{running.message}</p>}
      <Feedback result={result} />
      {!mine && s.problem && <p className="error">前回は取得できませんでした: {s.problem}</p>}
      <p className="muted">最後に取得できた日時: {s.success ?? "まだありません"}</p>
    </div>
  );
}

function SiteCard({ site }: { site: Site }) {
  const { repo } = useServices();
  const { revision } = useRevision();
  const { result, run: act } = useAction();
  const run = (task: () => Promise<unknown>) => void act(task);
  const running = useSyncRunning();
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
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
  const s = state.data;
  if (!s) return <Feedback loadError={state.error} />;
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
      {site.id === "rakuten-bank" && <PassphraseForm run={act} />}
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
      <Feedback result={result} />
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
        を起動したとき、その日まだ取得していなければ自動で始まります。楽天銀行の合言葉は、登録しておけば自動で答えます。ワンタイムキーなどのほかの追加の認証は自動では行いません。止まったときは「画面を開いて取得」を押し、画面で認証してください。続きは自動で進みます。
      </p>
      <p className="hint">
        ログイン情報は、この PC の Windows の資格情報マネージャーにだけ保存します。AI
        には送りません。自動で押すのは「ログイン」「認証する」「明細」「CSV
        ダウンロード」だけです。暗証番号など、振込に使う情報は入力しないでください。
      </p>
      {SITES.map((s) => (
        <SiteCard key={s.id} site={s} />
      ))}
      <h2>通販の購入履歴</h2>
      <p className="hint">
        購入履歴のページを Oiko
        の中の専用の窓で開き、注文日・注文番号・商品名・値段・支払額だけを読んで、商品ごとの明細にします。住所や支払い方法は読みません。ログインは画面でご自分で行ってください。ID
        とパスワードは Oiko に保存しませんが、ログインした状態はこの PC
        の専用の窓に残ります。取り込むのは先月の初日からの注文です（Amazon は長くても直近 3 か月）。Kindle
        などのデジタル注文は対象外です。
      </p>
      <p className="hint">
        カードや銀行の請求と金額が合う注文は自動で結びつけ、二重に数えません。金額が合わないもの（ポイント払いを後で変えたなど）や相手が
        1 つに決まらないものは結びつけないので、取引一覧で結びつけてください。
      </p>
      <p className="hint">
        サイトの利用規約は、プログラムによるデータの収集を制限していることがあります。規約を確かめたうえで、ご自分の判断で使ってください。
      </p>
      {SHOPS.map((s) => (
        <ShopCard key={s.id} shop={s} />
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
