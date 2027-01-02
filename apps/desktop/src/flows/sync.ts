import { downloadPeriod, Pilot, SITES, type Site, type SiteId } from "@oiko/adapter-rakuten-web";
import { OrderPilot, SHOPS, type Shop, type ShopId } from "@oiko/adapter-shop-web";
import type { LedgerRepository } from "@oiko/core";
import { useSyncExternalStore } from "react";
import { errorMessage, localDate } from "../format";
import { hasSecret } from "../platform/secrets";
import { onDownload, syncWindow } from "../platform/syncWindow";
import { importAndClassify, importOrders } from "./importFlow";

const TICK = 1_500;
/** 画面を開いた実行で、利用者の操作を待つ上限 */
const MANUAL_LIMIT = 15 * 60_000;
const AUTO_LIMIT = 4 * 60_000;

type TargetId = SiteId | ShopId;

export const syncKey = {
  auto: (id: TargetId) => `sync.${id}.auto`,
  lastAttempt: (id: TargetId) => `sync.${id}.lastAttempt`,
  lastSuccess: (id: TargetId) => `sync.${id}.lastSuccess`,
  /** 最後に取得できた日（YYYY-MM-DD）。次に取る期間を決める */
  successDate: (id: TargetId) => `sync.${id}.successDate`,
  /** 直近の失敗の理由。成功したら空 */
  problem: (id: TargetId) => `sync.${id}.problem`,
  /** ログインに失敗したため自動の実行を止めている */
  blocked: (id: TargetId) => `sync.${id}.blocked`,
};
const CARD_RULE = "sync.cardRuleCreated";

// ---------- 実行中の状態（画面に見せる） ----------

interface Running {
  id: TargetId;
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

/** 購入履歴を開いて読み、新しい注文を取り込む。ログインは利用者が画面で行う */
async function driveShop(repo: LedgerRepository, shop: Shop, manual: boolean): Promise<string> {
  const last = await repo.getSetting(syncKey.successDate(shop.id));
  const pilot = new OrderPilot(shop, downloadPeriod(localDate(), last).from);
  const began = Date.now();
  const say = (message: string) => setRunning({ id: shop.id, message });
  let outline = "";
  let finished = false;
  let failure: unknown = null;
  try {
    await syncWindow.open(shop.id, manual);
    while (!finished) {
      await new Promise((r) => setTimeout(r, TICK));
      const page = await syncWindow.orders(shop.id).catch((e: unknown) => {
        throw e === "closed" ? new SyncProblem("読み終わる前に画面が閉じられました") : e;
      });
      const action = pilot.next(page ?? { kind: "loading" }, Date.now());
      if (action.type === "done") finished = true;
      if (action.type === "needUser") {
        if (action.unreadable && !outline)
          outline = await syncWindow.outline(shop.id).then(
            (path) => `。画面の骨組み（文字は伏せてあります）を保存しました: ${path}`,
            () => "",
          );
        if (!manual) throw new SyncProblem(`${action.reason}${outline}`);
        say(`${action.reason}${outline}`);
      }
      if (action.type === "goto") {
        say("購入履歴を読んでいます…");
        await syncWindow.goto(shop.id, action.url);
      }
      if (action.type === "lookup") {
        const key = (id: string) => `${shop.sourceKind}:${id}`;
        const known = new Set(await repo.findImportedKeys(shop.sourceKind, action.ids.map(key)));
        pilot.resolve(action.ids.filter((id) => !known.has(key(id))));
      }
      if (!finished && Date.now() - began > (manual ? MANUAL_LIMIT : AUTO_LIMIT))
        throw new SyncProblem(`時間内に終わりませんでした${outline}`);
    }
  } catch (e) {
    failure = e;
  } finally {
    await syncWindow.close(shop.id).catch(() => undefined);
  }
  // 途中で止まっても、読み終えた注文は取り込む（残りは次の取得で読む）
  const added = await importOrders(repo, shop, pilot.orders);
  if (failure) throw failure;
  const notes = [`新規 ${added} 件`];
  if (pilot.skipped.length > 0) notes.push(`支払額を読めなかった注文 ${pilot.skipped.length} 件`);
  if (pilot.truncated) notes.push("古い注文は途中までしか読めませんでした");
  return notes.join("、");
}

/** 1 つのサイトから取得して取り込む。結果は設定に残す */
export async function syncSite(repo: LedgerRepository, id: TargetId, manual: boolean): Promise<void> {
  const site = SITES.find((s) => s.id === id);
  const shop = SHOPS.find((s) => s.id === id);
  if (running) return;
  setRunning({ id, message: "サイトを開いています…" });
  try {
    await repo.setSetting(syncKey.lastAttempt(id), localDate());
    if (id === "rakuten-bank") await ensureCardRule(repo);
    const outcome = shop
      ? await driveShop(repo, shop, manual)
      : `新規 ${site ? await drive(repo, site, manual) : 0} 件`;
    await repo.setSetting(syncKey.lastSuccess(id), `${new Date().toLocaleString("ja-JP")}（${outcome}）`);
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
    for (const { id } of [...SITES, ...SHOPS]) {
      if (running) break;
      if ((await repo.getSetting(syncKey.auto(id))) !== "on") continue;
      if (await repo.getSetting(syncKey.blocked(id))) continue;
      if ((await repo.getSetting(syncKey.lastAttempt(id))) === localDate()) continue;
      // 通販はログイン情報を預からない（前のログインが切れていれば、利用者に頼んで終わる）
      const site = SITES.find((s) => s.id === id);
      if (site && !(await hasSecret(site.id))) continue;
      await syncSite(repo, id, false);
      ran = true;
    }
  } finally {
    syncingAll = false;
  }
  return ran;
}
