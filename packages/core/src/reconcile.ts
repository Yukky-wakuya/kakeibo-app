/** 重なりの照合（純粋関数）。明細側の組み合わせのうち、合計が請求の金額と一致するものを探す。 */

export interface MatchItem {
  id: number;
  date: string;
  amount: number;
}

export interface OverlapCandidate {
  chargeId: number;
  detailIds: number[];
  /** 同じ評価の別解がある */
  ambiguous: boolean;
}

export interface MatchOptions {
  /** 請求日の前後この日数以内の明細を対象にする */
  windowDays: number;
  /** 1 件の請求に結びつける明細の最大件数 */
  maxGroupSize?: number;
  /** 1 件の請求について調べる明細の最大件数（日付の近い順） */
  maxCandidates?: number;
}

const DAY = 86_400_000;
export const dayNumber = (date: string) =>
  Math.round(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / DAY);

interface Solution {
  ids: number[];
  size: number;
  distance: number;
}

const better = (a: Solution, b: Solution) => a.size - b.size || a.distance - b.distance;

/** target に一致する組み合わせのうち最良のものと、同点の別解があるかを返す */
function bestSubset(
  items: readonly { id: number; amount: number; distance: number }[],
  target: number,
  maxSize: number,
): { best: Solution; ambiguous: boolean } | null {
  let best: Solution | null = null;
  let ties = 0;
  const chosen: number[] = [];
  const walk = (start: number, sum: number, distance: number) => {
    if (chosen.length > 0 && sum === target) {
      const s = { ids: [...chosen], size: chosen.length, distance };
      const cmp = best === null ? -1 : better(s, best);
      if (cmp < 0) {
        best = s;
        ties = 0;
      } else if (cmp === 0) ties++;
    }
    if (chosen.length === maxSize) return;
    // 件数が最良解を超える探索は打ち切る
    if (best !== null && chosen.length >= (best as Solution).size) return;
    for (let i = start; i < items.length; i++) {
      const it = items[i] as (typeof items)[number];
      chosen.push(it.id);
      walk(i + 1, sum + it.amount, distance + it.distance);
      chosen.pop();
    }
  };
  walk(0, 0, 0);
  return best === null ? null : { best, ambiguous: ties > 0 };
}

/**
 * 請求の日付順に、まだ使っていない明細から最良の組み合わせを割り当てる。
 * 評価は「件数が少ない → 日付の差の合計が小さい」の順。0 円の明細は使わない。
 */
export function findOverlapCandidates(
  details: readonly MatchItem[],
  charges: readonly MatchItem[],
  options: MatchOptions,
): OverlapCandidate[] {
  const maxSize = options.maxGroupSize ?? 6;
  const maxCandidates = options.maxCandidates ?? 16;
  const used = new Set<number>();
  const pool = details.filter((d) => d.amount !== 0).map((d) => ({ ...d, day: dayNumber(d.date) }));
  const ordered = [...charges].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const result: OverlapCandidate[] = [];
  for (const charge of ordered) {
    const day = dayNumber(charge.date);
    const near = pool
      .filter((d) => !used.has(d.id) && Math.abs(d.day - day) <= options.windowDays)
      .map((d) => ({ id: d.id, amount: d.amount, distance: Math.abs(d.day - day) }))
      .sort((a, b) => a.distance - b.distance || a.id - b.id)
      .slice(0, maxCandidates);
    const found = bestSubset(near, charge.amount, maxSize);
    if (!found) continue;
    for (const id of found.best.ids) used.add(id);
    result.push({
      chargeId: charge.id,
      detailIds: [...found.best.ids].sort((a, b) => a - b),
      ambiguous: found.ambiguous,
    });
  }
  return result;
}
