/** 1 対 1 の組（重複・振替）の探索（純粋関数） */
import { dayNumber } from "./dates";

export interface PairItem {
  id: number;
  date: string;
  amount: number;
  kind: string;
  fromAccount: string | null;
  toAccount: string | null;
  store: string;
  sourceKind: string;
}

export interface PairCandidate {
  firstId: number;
  secondId: number;
  /** 同じ評価の別の相手がいる */
  ambiguous: boolean;
}

/** お店の名前の近さ（0: 同じか一方が他方を含む、1: 違う） */
export function storeDistance(a: string, b: string): number {
  const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toUpperCase();
  const x = norm(a);
  const y = norm(b);
  if (x === y) return 0;
  if (x && y && (x.includes(y) || y.includes(x))) return 0;
  return 1;
}

interface Scored {
  a: PairItem;
  b: PairItem;
  score: [number, number];
}

/** 評価の良い順に、まだ使っていない 2 件を組にする */
function greedy(pairs: Scored[]): PairCandidate[] {
  pairs.sort(
    (p, q) => p.score[0] - q.score[0] || p.score[1] - q.score[1] || p.a.id - q.a.id || p.b.id - q.b.id,
  );
  const used = new Set<number>();
  const out: PairCandidate[] = [];
  for (const p of pairs) {
    if (used.has(p.a.id) || used.has(p.b.id)) continue;
    // まだ使われていない相手で、同じ評価の組がほかにあれば要確認
    const ambiguous = pairs.some(
      (q) =>
        q !== p &&
        q.score[0] === p.score[0] &&
        q.score[1] === p.score[1] &&
        !used.has(q.a.id) &&
        !used.has(q.b.id) &&
        (q.a.id === p.a.id || q.b.id === p.b.id || q.a.id === p.b.id || q.b.id === p.a.id),
    );
    used.add(p.a.id);
    used.add(p.b.id);
    out.push({ firstId: p.a.id, secondId: p.b.id, ambiguous });
  }
  return out.sort((x, y) => x.firstId - y.firstId);
}

export const accountOf = (i: Pick<PairItem, "kind" | "fromAccount" | "toAccount">) =>
  i.kind === "income" ? i.toAccount : i.fromAccount;

/**
 * 取込元が違う、同じ口座・種類・金額の 2 件（日付の差が windowDays 以内）。
 * first は id の小さい方（先に取り込んだ方）。
 */
export function findDuplicatePairs(items: readonly PairItem[], windowDays: number): PairCandidate[] {
  const groups = new Map<string, PairItem[]>();
  for (const i of items) {
    if (i.amount === 0 || (i.kind !== "payment" && i.kind !== "income")) continue;
    const account = accountOf(i);
    if (!account) continue;
    const key = `${i.kind}|${account}|${i.amount}`;
    const g = groups.get(key) ?? [];
    g.push(i);
    groups.set(key, g);
  }
  const pairs: Scored[] = [];
  for (const g of groups.values()) {
    const sorted = [...g].sort((x, y) => x.id - y.id);
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i] as PairItem;
        const b = sorted[j] as PairItem;
        if (a.sourceKind === b.sourceKind) continue;
        const days = Math.abs(dayNumber(a.date) - dayNumber(b.date));
        if (days > windowDays) continue;
        pairs.push({ a, b, score: [days, storeDistance(a.store, b.store)] });
      }
    }
  }
  return greedy(pairs);
}

/**
 * 口座 X の支出（first）と、口座 Y（X ≠ Y）の同額の収入（second）で、日付の差が windowDays 以内のもの。
 */
export function findTransferPairs(items: readonly PairItem[], windowDays: number): PairCandidate[] {
  const incomes = new Map<number, PairItem[]>();
  for (const i of items) {
    if (i.kind !== "income" || i.amount <= 0 || !i.toAccount) continue;
    const g = incomes.get(i.amount) ?? [];
    g.push(i);
    incomes.set(i.amount, g);
  }
  const pairs: Scored[] = [];
  for (const out of items) {
    if (out.kind !== "payment" || out.amount <= 0 || !out.fromAccount) continue;
    for (const inn of incomes.get(out.amount) ?? []) {
      if (inn.toAccount === out.fromAccount) continue;
      const days = Math.abs(dayNumber(out.date) - dayNumber(inn.date));
      if (days > windowDays) continue;
      pairs.push({ a: out, b: inn, score: [days, 0] });
    }
  }
  return greedy(pairs);
}
