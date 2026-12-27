const yenFormat = new Intl.NumberFormat("ja-JP");

export const yen = (n: number) => `${n < 0 ? "-" : ""}¥${yenFormat.format(Math.abs(n))}`;

export const KIND_LABEL = { payment: "支出", income: "収入", transfer: "振替", balance: "残高調整" } as const;

export const LINK_LABEL = { overlap: "照合", duplicate: "重複", transfer: "振替" } as const;

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(y, m, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/** 入力された金額（カンマ・全角数字・¥ を許す）を整数にする。整数でなければ NaN */
export function parseAmount(text: string): number {
  const s = text
    .replace(/[０-９－]/g, (c) => (c === "－" ? "-" : String.fromCharCode(c.charCodeAt(0) - 0xfee0)))
    .replace(/[,，¥￥\s円]/g, "");
  return /^-?\d+$/.test(s) ? Number(s) : Number.NaN;
}

/** 利用者の時刻での日付（YYYY-MM-DD） */
export const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
