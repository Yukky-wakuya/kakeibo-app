export interface CsvRow {
  /** 行が始まる物理行番号（1 始まり） */
  line: number;
  fields: string[];
}

/** RFC 4180 形式の CSV を解析する。空行は読み飛ばす。 */
export function parseCsv(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldStarted = false;
  let line = 1;
  let rowStartLine = 1;

  const endRow = () => {
    fields.push(field);
    const isBlank = fields.length === 1 && fields[0] === "" && !fieldStarted;
    if (!isBlank) rows.push({ line: rowStartLine, fields });
    fields = [];
    field = "";
    fieldStarted = false;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field === "") {
      inQuotes = true;
      fieldStarted = true;
    } else if (ch === ",") {
      fields.push(field);
      field = "";
      fieldStarted = true;
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
      line++;
      rowStartLine = line;
    } else {
      field += ch;
      fieldStarted = true;
    }
  }
  if (inQuotes) throw new Error(`引用符が閉じられていません（${rowStartLine} 行目）`);
  if (field !== "" || fields.length > 0 || fieldStarted) endRow();
  return rows;
}
