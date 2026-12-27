/** 金額はすべて整数円（憲章 III） */

export const yen = (n: number) => `${n < 0 ? "-" : ""}¥${Math.abs(n).toLocaleString("ja-JP")}`;

/** "1,234" "¥1,234" "1234円" "-550" "△550" "(550)" と全角の数字 → 整数円。空は null、解釈できなければ NaN */
export function parseYen(raw: string): number | null {
  let s = raw
    .trim()
    .normalize("NFKC")
    .replace(/[,\s¥\\円]/g, "");
  if (s === "") return null;
  let negative = false;
  if (/^[-−△▲]/.test(s)) {
    negative = true;
    s = s.slice(1);
  } else if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  } else if (s.startsWith("+")) s = s.slice(1);
  if (!/^\d+$/.test(s)) return Number.NaN;
  const n = Number(s);
  return negative && n !== 0 ? -n : n;
}
