/** 日付・金額の文字列を解釈する（銀行・カードごとの表記ゆれに対応） */

const pad = (n: number) => String(n).padStart(2, "0");

function valid(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** 2026/1/5, 2026-01-05, 2026.1.5, 20260105, 2026年1月5日 → 2026-01-05。解釈できなければ null */
export function parseDate(raw: string): string | null {
  const s = raw.trim().normalize("NFKC");
  let m = /^(\d{4})[/\-.年](\d{1,2})[/\-.月](\d{1,2})日?(?:\s.*)?$/.exec(s);
  if (m) return valid(+(m[1] as string), +(m[2] as string), +(m[3] as string));
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return valid(+(m[1] as string), +(m[2] as string), +(m[3] as string));
  return null;
}

/** "1,234" "¥1,234" "1234円" "-550" "△550" "(550)" → 整数円。空は null、解釈できなければ NaN */
export function parseAmount(raw: string): number | null {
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
  return negative ? -n : n;
}

/** 日付の列に数字が含まれない行（合計行・空行など）は明細ではないとみなす */
export const looksLikeData = (dateCell: string) => /\d/.test(dateCell);
