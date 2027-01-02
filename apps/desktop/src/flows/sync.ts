import { downloadPeriod, Pilot, SITES, type Site, type SiteId } from "@oiko/adapter-rakuten-web";
import type { LedgerRepository } from "@oiko/core";
import { useSyncExternalStore } from "react";
import { errorMessage, localDate } from "../format";
import { hasSecret } from "../platform/secrets";
import { onDownload, syncWindow } from "../platform/syncWindow";
import { importAndClassify } from "./importFlow";

const TICK = 1_500;
/** 画面を開いた実行で、利用者の操作を待つ上限 */
const MANUAL_LIMIT = 15 * 60_000;
const AUTO_LIMIT = 4 * 60_000;

export const syncKey = {
  auto: (id: SiteId) => `sync.${id}.auto`,
  lastAttempt: (id: SiteId) => `sync.${id}.lastAttempt`,
  lastSuccess: (id: SiteId) => `sync.${id}.lastSuccess`,
  /** 最後に取得できた日（YYYY-MM-DD）。次に取る期間を決める */
  successDate: (id: SiteId) => `sync.${id}.successDate`,
  /** 直近の失敗の理由。成功したら空 */
  problem: (id: SiteId) => `sync.${id}.problem`,
  /** ログインに失敗したため自動の実行を止めている */
  blocked: (id: SiteId) => `sync.${id}.blocked`,
};
const CARD_RULE = "sync.cardRuleCreated";

// ---------- 実行中の状態（画面に見せる） ----------

interface Running {
  id: SiteId;
  message: string;
}
let running: Running | null = null;
const listeners = new Set<() => void>();
function setRunning(r: Running | null) {
  running = r;
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** 複数のサイトを順に取得している（サイトの合間も含む） */
let syncingAll = false;
export const isSyncing = () => syncingAll || running !== null;
export const useSyncRunning = () => useSyncExternalStore(subscribe, () => running);

// ---------- 実行 ----------

/** カードの引き落としを振替にするルールを 1 度だけ作る（カードの明細との二重計上を防ぐ） */
async function ensureCardRule(repo: LedgerRepository) {
  if (await repo.getSetting(CARD_RULE)) return;
  const storePattern = "カードサービス";
  if (!(await repo.listTransferRules()).some((r) => r.storePattern.includes(storePattern)))
    await repo.createTransferRule({ storePattern, accountId: null });
  await repo.setSetting(CARD_RULE, "yes");
}

class SyncProblem extends Error {
  constructor(
    message: string,
    readonly loginFailed = false,
  ) {
    super(message);
  }
}

async function drive(repo: LedgerRepository, site: Site, manual: boolean): Promise<number> {
  const pilot = new Pilot(
    site,
    await hasSecret(site.id),
    site.id === "rakuten-bank" && (await hasSecret("rakuten-bank-passphrase")),
  );
  const files: { name: string; bytes: Uint8Array }[] = [];
  const unlisten = await onDownload(site.id, (name, bytes) => files.push({ name, bytes }));
  const began = Date.now();
  const say = (message: string) => setRunning({ id: site.id, message });
  let added = 0;
  try {
    await syncWindow.open(site.id, manual);
    for (;;) {
      await new Promise((r) => setTimeout(r, TICK));
      for (const f of files.splice(0)) {
        const r = await importAndClassify(repo, f.name, f.bytes);
        added += r.newCount;
        pilot.downloaded(Date.now());
      }
      const snapshot = await syncWindow.snapshot(site.id).catch((e: unknown) => {
        if (e !== "closed") throw e;
        return "closed" as const;
      });
      // 窓が閉じられる直前に届いた CSV を取りこぼさない
      if (files.length > 0) continue;
      if (snapshot === "closed") {
        if (pilot.downloads > 0) return added;
        throw new SyncProblem("CSV を受け取る前に画面が閉じられました");
      }
      const action = pilot.next(snapshot, Date.now());
      if (action.type === "done") return added;
      if (action.type === "needUser") {
        if (!manual) throw new SyncProblem(action.reason, action.loginFailed);
        say(action.reason);
      } else if (action.type !== "wait") say("自動で操作しています…");
      if (action.type === "login") await syncWindow.login(site.id);
      if (action.type === "passphrase") {
        const reason = await syncWindow.passphrase(site.id);
        if (reason) pilot.passphraseFailed(reason);
      }
      if (action.type === "period") {
        const last = await repo.getSetting(syncKey.successDate(site.id));
        await syncWindow.period(site.id, downloadPeriod(localDate(), last));
      }
      if (action.type === "click") await syncWindow.click(site.id, action.index);
      if (action.type === "goto") await syncWindow.goto(site.id, action.url);
      if (Date.now() - began > (manual ? MANUAL_LIMIT : AUTO_LIMIT)) {
        if (pilot.downloads > 0) return added;
        throw new SyncProblem("時間内に終わりませんでした");
      }
    }
  } finally {
    unlisten();
    await syncWindow.close(site.id).catch(() => undefined);
  }
}

/** 1 つのサイトから取得して取り込む。結果は設定に残す */
export async function syncSite(repo: LedgerRepository, id: SiteId, manual: boolean): Promise<void> {
  const site = SITES.find((s) => s.id === id);
  if (!site || running) return;
  setRunning({ id, message: "サイトを開いています…" });
  try {
    await repo.setSetting(syncKey.lastAttempt(id), localDate());
    if (id === "rakuten-bank") await ensureCardRule(repo);
    const added = await drive(repo, site, manual);
    await repo.setSetting(
      syncKey.lastSuccess(id),
      `${new Date().toLocaleString("ja-JP")}（新規 ${added} 件）`,
    );
    await repo.setSetting(syncKey.successDate(id), localDate());
    await repo.setSetting(syncKey.problem(id), "");
    await repo.setSetting(syncKey.blocked(id), "");
  } catch (e) {
    await repo.setSetting(syncKey.problem(id), errorMessage(e));
    if (e instanceof SyncProblem && e.loginFailed) await repo.setSetting(syncKey.blocked(id), "yes");
  } finally {
    setRunning(null);
  }
}

/** 自動取得が有効で、今日まだ試していないサイトを順に取得する */
export async function syncDue(repo: LedgerRepository): Promise<boolean> {
  if (isSyncing()) return false;
  syncingAll = true;
  let ran = false;
  try {
    for (const { id } of SITES) {
      if (running) break;
      if ((await repo.getSetting(syncKey.auto(id))) !== "on") continue;
      if (await repo.getSetting(syncKey.blocked(id))) continue;
      if ((await repo.getSetting(syncKey.lastAttempt(id))) === localDate()) continue;
      if (!(await hasSecret(id))) continue;
      await syncSite(repo, id, false);
      ran = true;
    }
  } finally {
    syncingAll = false;
  }
  return ran;
}
