import { toDate } from "@oiko/core";

/** 2026/1/5, 2026-01-05, 2026.1.5, 20260105, 2026年1月5日 → 2026-01-05。解釈できなければ null */
export function parseDate(raw: string): string | null {
  const s = raw.trim().normalize("NFKC");
  let m = /^(\d{4})[/\-.年](\d{1,2})[/\-.月](\d{1,2})日?(?:\s.*)?$/.exec(s);
  if (m) return toDate(+(m[1] as string), +(m[2] as string), +(m[3] as string));
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return toDate(+(m[1] as string), +(m[2] as string), +(m[3] as string));
  return null;
}

/** 日付の列に数字が含まれない行（合計行・空行など）は明細ではないとみなす */
export const looksLikeData = (dateCell: string) => /\d/.test(dateCell);
