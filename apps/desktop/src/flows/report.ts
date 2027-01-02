import { ClaudeReportWriter } from "@oiko/adapter-claude";
import { SlackNotifier } from "@oiko/adapter-slack";
import {
  dueWeek,
  type LedgerRepository,
  type OwnerSettings,
  type Period,
  previousWeek,
  type Report,
  type WeeklyFacts,
  weeklyFacts,
  weeklyReport,
} from "@oiko/core";
import { errorMessage, localDate } from "../format";
import { hasSecret, slackPost } from "../platform/secrets";
import { isTestDatabase } from "../services";
import { aiClient } from "./ai";
import { isSyncing } from "./sync";

export const reportKey = {
  /** 支出の割り振り（OwnerSettings の JSON） */
  owners: "report.owners",
  /** "off" なら自動で送らない */
  auto: "report.auto",
  /** 最後に送った週の月曜日 */
  week: "report.week",
  lastAttempt: "report.lastAttempt",
  /** 自動の送信に失敗した理由。成功したら空 */
  problem: "report.problem",
  /** 最後に送ったレポート（SentReport の JSON） */
  last: "report.last",
};

export interface Draft {
  period: Period;
  report: Report;
  /** AI のコメントを付けられなかった理由 */
  aiError: string | null;
}

export interface SentReport extends Report {
  sentAt: string;
}

export async function ownerSettings(repo: LedgerRepository): Promise<OwnerSettings> {
  const saved = await repo.getSetting(reportKey.owners);
  return saved ? (JSON.parse(saved) as OwnerSettings) : { people: [], assigned: {} };
}

async function write(repo: LedgerRepository, facts: WeeklyFacts): Promise<Draft> {
  const period = { from: facts.from, to: facts.to };
  try {
    const client = await aiClient(repo);
    if (!client) throw new Error("AI の用意ができていません（「AI 分類」で設定できます）");
    const comment = await new ClaudeReportWriter(client).comment(facts);
    return { period, report: weeklyReport(facts, comment), aiError: null };
  } catch (e) {
    return { period, report: weeklyReport(facts, null), aiError: errorMessage(e) };
  }
}

export const draftReport = async (repo: LedgerRepository, period: Period) =>
  write(repo, await weeklyFacts(repo, period, await ownerSettings(repo)));

export async function sendReport(repo: LedgerRepository, { period, report }: Draft): Promise<void> {
  if (isTestDatabase()) throw new Error("テスト用のデータは送りません");
  await new SlackNotifier(slackPost).send(report);
  const sent: SentReport = { ...report, sentAt: new Date().toLocaleString("ja-JP") };
  await repo.setSetting(reportKey.last, JSON.stringify(sent));
  await repo.setSetting(reportKey.problem, "");
  // 手で先週分を送ったら、同じ週を自動でもう一度送らない
  if (period.from === previousWeek(localDate()).from) await repo.setSetting(reportKey.week, period.from);
}

let running = false;

/** 送るべき週があれば、レポートを作って Slack に送る。何か記録したら true */
export async function reportDue(repo: LedgerRepository): Promise<boolean> {
  if (running || isSyncing() || isTestDatabase()) return false;
  running = true;
  try {
    const today = localDate();
    if ((await repo.getSetting(reportKey.auto)) === "off") return false;
    if ((await repo.getSetting(reportKey.lastAttempt)) === today) return false;
    const at = await repo.lastImportAt();
    const week = dueWeek({
      today,
      lastUpdate: at && localDate(new Date(at)),
      reportedWeek: await repo.getSetting(reportKey.week),
    });
    if (!week || !(await hasSecret("slack"))) return false;
    const facts = await weeklyFacts(repo, week, await ownerSettings(repo));
    if (facts.count === 0) return false;
    await repo.setSetting(reportKey.lastAttempt, today);
    try {
      await sendReport(repo, await write(repo, facts));
    } catch (e) {
      await repo.setSetting(reportKey.problem, errorMessage(e));
    }
    return true;
  } finally {
    running = false;
  }
}
