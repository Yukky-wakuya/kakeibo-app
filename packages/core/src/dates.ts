import type { Period } from "./model";

/** 日付はすべて YYYY-MM-DD の文字列で扱う（時差の影響を受けない） */

const DAY = 86_400_000;

/** 年月日を日付にする。存在しない日なら null */
export function toDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    return null;
  return date.toISOString().slice(0, 10);
}

/** YYYY-MM-DD の形で、実在する日付か */
export function isDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m !== null && toDate(Number(m[1]), Number(m[2]), Number(m[3])) !== null;
}

/** 1970-01-01 からの日数 */
export const dayNumber = (date: string) =>
  Math.round(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / DAY);

export const addDays = (date: string, days: number) =>
  new Date((dayNumber(date) + days) * DAY).toISOString().slice(0, 10);

/** 日付を含む週（月曜〜日曜） */
export function weekOf(date: string): Period {
  // 1970-01-01（0 日目）は木曜
  const from = addDays(date, -((dayNumber(date) + 3) % 7));
  return { from, to: addDays(from, 6) };
}

export const previousWeek = (date: string): Period => weekOf(addDays(date, -7));

/** 月（YYYY-MM）の初日から末日まで */
export function monthPeriod(month: string): Period {
  const [year, m] = month.split("-").map(Number) as [number, number];
  return { from: `${month}-01`, to: new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10) };
}
