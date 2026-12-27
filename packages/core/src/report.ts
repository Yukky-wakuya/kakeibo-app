import { budgetStatus } from "./budget";
import { isPersonalTransfer } from "./classify";
import { addDays, previousWeek } from "./dates";
import { isCounted, type Period, type Report, type WeeklyFacts } from "./model";
import { yen } from "./money";
import type { LedgerRepository } from "./ports";

/** 自動で送るべき週。今週に入ってから記録が更新され、前の週をまだ送っていなければ前の週を返す */
export function dueWeek(input: {
  today: string;
  /** 最後に新しい明細が入った日 */
  lastUpdate: string | null;
  /** 最後に送った週の月曜日 */
  reportedWeek: string | null;
}): Period | null {
  const week = previousWeek(input.today);
  if (input.lastUpdate === null || input.lastUpdate <= week.to) return null;
  return input.reportedWeek !== null && input.reportedWeek >= week.from ? null : week;
}

const LARGEST = 5;

export async function weeklyFacts(repo: LedgerRepository, period: Period): Promise<WeeklyFacts> {
  const now = await repo.periodSummary(period.from, period.to);
  const before = await repo.periodSummary(addDays(period.from, -7), addDays(period.to, -7));
  const month = await repo.periodSummary(`${period.to.slice(0, 7)}-01`, period.to);
  const rows = (await repo.listTransactions({ from: period.from, to: period.to })).filter(isCounted);
  const payments = rows.filter((r) => r.kind === "payment");
  const previous = new Map(before.expenseByCategory.map((c) => [c.id, c.amount]));
  return {
    ...period,
    count: payments.length + rows.filter((r) => r.kind === "income").length,
    income: now.income,
    expense: now.expense,
    previousIncome: before.income,
    previousExpense: before.expense,
    categories: now.expenseByCategory.map((c) => ({
      name: c.key,
      amount: c.amount,
      previous: previous.get(c.id) ?? 0,
    })),
    budgets: budgetStatus(await repo.listCategories(), month.expenseByCategory),
    largest: payments
      .filter((r) => r.amount > 0)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, LARGEST)
      .map((r) => {
        const store = r.store || r.item || "（お店の記録なし）";
        return { date: r.date, store: isPersonalTransfer(store) ? "振込" : store, amount: r.amount };
      }),
  };
}

const day = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
const difference = (now: number, before: number) =>
  now === before
    ? "前の週と同じ"
    : `前の週より ${yen(Math.abs(now - before))} ${now > before ? "多い" : "少ない"}`;

/** 数字はすべてここで書く。comment は AI のコメント（なければ省く） */
export function weeklyReport(f: WeeklyFacts, comment: string | null): Report {
  const section = (title: string, lines: string[]) =>
    lines.length === 0 ? [] : [[title, ...lines.map((l) => `・${l}`)].join("\n")];
  return {
    title: `Oiko 週間レポート ${day(f.from)}〜${day(f.to)}`,
    body: [
      `支出 ${yen(f.expense)}（${difference(f.expense, f.previousExpense)}）\n収入 ${yen(f.income)}（${difference(f.income, f.previousIncome)}）`,
      ...(comment ? [comment] : []),
      ...section(
        "カテゴリ別の支出",
        f.categories.map((c) => `${c.name} ${yen(c.amount)}（前の週 ${yen(c.previous)}）`),
      ),
      ...section(
        `${Number(f.to.slice(5, 7))}月の予算（${day(f.to)} まで）`,
        f.budgets.map(
          (b) =>
            `${b.name} ${yen(b.spent)} / ${yen(b.budget)}（${b.rest < 0 ? `⚠ ${yen(-b.rest)} 超過` : `残り ${yen(b.rest)}`}）`,
        ),
      ),
      ...section(
        "大きな支出",
        f.largest.map((l) => `${day(l.date)} ${l.store} ${yen(l.amount)}`),
      ),
    ].join("\n\n"),
  };
}
