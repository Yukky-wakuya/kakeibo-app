import { isSlackWebhook, SlackNotifier } from "@oiko/adapter-slack";
import { previousWeek, weekOf } from "@oiko/core";
import { useState } from "react";
import { errorMessage, localDate } from "../format";
import { deleteSecret, hasSecret, setSecret, slackPost } from "../platform/secrets";
import { type Draft, draftReport, reportKey, type SentReport, sendReport } from "../report";
import { useRevision } from "../revision";
import { useServices } from "../services";
import { useData } from "../useData";

export function ReportView() {
  const { repo } = useServices();
  const { revision, bump } = useRevision();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const state = useData(async () => {
    const last = await repo.getSetting(reportKey.last);
    return {
      saved: await hasSecret("slack"),
      auto: (await repo.getSetting(reportKey.auto)) !== "off",
      problem: await repo.getSetting(reportKey.problem),
      last: last ? (JSON.parse(last) as SentReport) : null,
    };
  }, [revision]);

  async function run(task: () => Promise<string | null>) {
    setBusy(true);
    setMessage(null);
    try {
      const text = await task();
      if (text) setMessage({ ok: true, text });
    } catch (e) {
      setMessage({ ok: false, text: errorMessage(e) });
    }
    setBusy(false);
    bump();
  }

  const make = (which: "this" | "last") =>
    void run(async () => {
      const today = localDate();
      const period = which === "last" ? previousWeek(today) : { ...weekOf(today), to: today };
      setDraft(await draftReport(repo, period));
      return null;
    });

  const s = state.data;
  return (
    <section>
      <h1>週間レポート</h1>
      <p className="hint">
        CSV の取り込みや自動取得で新しい明細が入ると、その前の週（月曜〜日曜）の家計を AI がまとめ、Slack
        に送ります。送るのは 1 週につき 1 回で、Oiko が起動している間だけ動きます。
      </p>
      <p className="hint">
        Slack と AI（Claude）に、収入・支出とカテゴリごとの金額、予算、大きな支出 5
        件の日付・お店・金額を送ります。口座とメモは送りません。振込の相手の名前は「振込」に置き換えます。AI
        の API キーとモデルは「AI 分類」の設定を使います。
      </p>
      {state.error && <p className="error">{state.error}</p>}
      {message && (
        <p className={message.ok ? "notice" : "error"} data-testid="report-message">
          {message.text}
        </p>
      )}
      {s && (
        <div className="card settings">
          <h2>送り先</h2>
          <form
            className="setting"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                if (!isSlackWebhook(url.trim()))
                  throw new Error("https://hooks.slack.com/services/ で始まる URL を入力してください");
                await setSecret("slack", url.trim());
                await repo.setSetting(reportKey.problem, "");
                await repo.setSetting(reportKey.lastAttempt, "");
                setUrl("");
                return "Webhook URL を Windows の資格情報マネージャーに保存しました";
              });
            }}
          >
            <label htmlFor="slack-url">Slack の Webhook URL</label>
            <input
              id="slack-url"
              type="password"
              autoComplete="off"
              placeholder={
                s.saved ? "登録済み（変えるときだけ入力）" : "https://hooks.slack.com/services/..."
              }
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <button type="submit" disabled={busy}>
              保存
            </button>
            {s.saved && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await new SlackNotifier(slackPost).send({
                        title: "Oiko からのテスト",
                        body: "Slack への通知を設定できました。",
                      });
                      return "Slack にテストを送りました";
                    })
                  }
                >
                  テストを送る
                </button>
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await deleteSecret("slack");
                      return "Webhook URL を削除しました";
                    })
                  }
                >
                  削除
                </button>
              </>
            )}
          </form>
          <p className="hint">
            api.slack.com/apps で「Create New App」→「From scratch」を選び、「Incoming Webhooks」を On
            にして「Add New Webhook」で送り先のチャンネルを選ぶと、URL が発行されます。
          </p>
          <label className="setting">
            <input
              type="checkbox"
              checked={s.auto}
              disabled={busy}
              onChange={(e) => {
                const v = e.target.checked ? "on" : "off";
                void run(async () => {
                  await repo.setSetting(reportKey.auto, v);
                  return null;
                });
              }}
            />
            新しい明細が入ったら、前の週のレポートを自動で送る
          </label>
          {s.problem && <p className="error">前回は自動で送れませんでした: {s.problem}</p>}
        </div>
      )}
      <div className="card settings">
        <h2>今すぐ作る</h2>
        <div className="setting">
          <button type="button" disabled={busy} onClick={() => make("last")} data-testid="report-last-week">
            先週のレポートを作る
          </button>
          <button type="button" disabled={busy} onClick={() => make("this")} data-testid="report-this-week">
            今週（今日まで）のレポートを作る
          </button>
          {busy && <span className="muted">処理中…</span>}
        </div>
        {draft && (
          <div data-testid="report-draft">
            {draft.aiError && <p className="error">AI のコメントを付けられませんでした: {draft.aiError}</p>}
            <h3>{draft.report.title}</h3>
            <p className="report-body">{draft.report.body}</p>
            <button
              type="button"
              className="primary"
              disabled={busy || !s?.saved}
              onClick={() =>
                void run(async () => {
                  await sendReport(repo, draft);
                  setDraft(null);
                  return "Slack に送りました";
                })
              }
            >
              この内容を Slack に送る
            </button>
          </div>
        )}
      </div>
      {s?.last && (
        <div className="card settings" data-testid="report-sent">
          <h2>最後に送ったレポート（{s.last.sentAt}）</h2>
          <h3>{s.last.title}</h3>
          <p className="report-body">{s.last.body}</p>
        </div>
      )}
    </section>
  );
}
