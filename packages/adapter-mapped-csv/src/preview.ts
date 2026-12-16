import { decodeText, parseCsv } from "@oiko/csv-kit";

export interface CsvPreview {
  encoding: string;
  rows: string[][];
  /** 見出し行と思われる行（数字を含まない欄が 2 つ以上ある最初の行） */
  headerIndex: number;
}

/** 取込形式を作る画面のために、先頭の行と見出し行の候補を返す */
export function previewCsv(bytes: Uint8Array, limit = 30): CsvPreview {
  const { text, encoding } = decodeText(bytes);
  const rows = parseCsv(text)
    .slice(0, limit)
    .map((r) => r.fields);
  const headerIndex = Math.max(
    0,
    rows.findIndex((f) => f.filter((c) => c.trim() !== "" && !/\d/.test(c)).length >= 2 && f.length >= 2),
  );
  return { encoding, rows, headerIndex };
}
