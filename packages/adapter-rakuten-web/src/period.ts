import { addDays, type Period } from "@oiko/core";

/**
 * 銀行の明細を取る期間。先月の初日から昨日まで（カードの 2 か月分にそろえる）。
 * 前回の取得がそれより古ければ、間が空かないよう前回の日から取る。重なった明細は二重に入らない。
 */
export function downloadPeriod(today: string, lastSuccess: string | null): Period {
  const lastMonth = `${addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7)}-01`;
  const from = lastSuccess && lastSuccess < lastMonth ? lastSuccess : lastMonth;
  return { from, to: addDays(today, -1) };
}
