import { budgetStatus } from "./budget";
import { addDays, previousWeek } from "./dates";
import { isCounted, type Period, type Report, type WeeklyFacts } from "./model";
import { yen } from "./money";
import { type OwnerSettings, ownerLabels, ownerResolver, UNASSIGNED } from "./owners";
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

export async function weeklyFacts(
  repo: LedgerRepository,
  period: Period,
  settings: OwnerSettings,
): Promise<WeeklyFacts> {
  const now = await repo.periodSummary(period.from, period.to);
  const before = await repo.periodSummary(addDays(period.from, -7), addDays(period.to, -7));
  const month = await repo.periodSummary(`${period.to.slice(0, 7)}-01`, period.to);
  const rows = (await repo.listTransactions({ from: period.from, to: period.to })).filter(isCounted);
  const categories = await repo.listCategories();
  const ownerOf = ownerResolver(categories, settings);
  const total = (summary: typeof now, owner: string) =>
    summary.expenseBySubcategory.reduce((sum, c) => sum + (ownerOf(c.id) === owner ? c.amount : 0), 0);
  const budgets = budgetStatus(categories, month.expenseByCategory);
  return {
    ...period,
    count: rows.filter((r) => r.kind === "payment" || r.kind === "income").length,
    income: now.income,
    expense: now.expense,
    previousIncome: before.income,
    previousExpense: before.expense,
    owners: ownerLabels(settings)
      .map((name) => ({ name, amount: total(now, name), previous: total(before, name) }))
      .filter((o) => o.name !== UNASSIGNED || o.amount !== 0 || o.previous !== 0),
    overBudget: budgets.length === 0 ? null : budgets.filter((b) => b.rest < 0),
  };
}

const day = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
const difference = (now: number, before: number) =>
  now === before
    ? "前の週と同じ"
    : `前の週より ${yen(Math.abs(now - before))} ${now > before ? "多い" : "少ない"}`;

/** 数字はすべてここで書く。comment は AI のコメント（なければ省く） */
export function weeklyReport(f: WeeklyFacts, comment: string | null): Report {
  const list = (title: string, lines: string[]) => [title, ...lines.map((l) => `・${l}`)].join("\n");
  const until = `${day(f.to)} まで`;
  const month = `${Number(f.to.slice(5, 7))}月`;
  return {
    title: `Oiko 週間レポート ${day(f.from)}〜${day(f.to)}`,
    body: [
      `支出 ${yen(f.expense)}（${difference(f.expense, f.previousExpense)}）\n収入 ${yen(f.income)}（${difference(f.income, f.previousIncome)}）`,
      list(
        "支出の割り振り",
        f.owners.map((o) => `${o.name} ${yen(o.amount)}（前の週 ${yen(o.previous)}）`),
      ),
      ...(f.overBudget === null
        ? []
        : f.overBudget.length === 0
          ? [`${month}の予算オーバーはありません（${until}）`]
          : [
              list(
                `⚠ ${month}の予算オーバー（${until}）`,
                f.overBudget.map(
                  (b) => `${b.name} ${yen(-b.rest)} 超過（${yen(b.spent)} / 予算 ${yen(b.budget)}）`,
                ),
              ),
            ]),
      ...(comment ? [comment] : []),
    ].join("\n\n"),
  };
}
