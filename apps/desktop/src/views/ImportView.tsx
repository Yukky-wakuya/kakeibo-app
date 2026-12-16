import { type ImportSummary, importFile } from "@oiko/core";
import { useState } from "react";
import { errorMessage } from "../format";
import { useRevision } from "../revision";
import { useServices } from "../services";

type Result = { fileName: string } & (
  | { ok: true; summary: ImportSummary & { sourceLabel: string } }
  | { ok: false; message: string }
);

export function ImportView() {
  const { repo, importers } = useServices();
  const { bump } = useRevision();
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[]>([]);

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    const out: Result[] = [];
    for (const file of Array.from(files)) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        out.push({
          fileName: file.name,
          ok: true,
          summary: await importFile(importers, repo, file.name, bytes),
        });
      } catch (e) {
        out.push({ fileName: file.name, ok: false, message: errorMessage(e) });
      }
    }
    setResults((prev) => [...out, ...prev]);
    setBusy(false);
    bump();
  }

  return (
    <section>
      <h1>取り込み</h1>
      <p className="hint">
        Zaim から書き出した CSV（UTF-8 / Shift_JIS）を選んでください。同じファイルや期間の重なるファイルを
        何度取り込んでも、取引は二重になりません。
      </p>
      <label className={busy ? "dropzone busy" : "dropzone"}>
        <input
          type="file"
          accept=".csv,text/csv"
          multiple
          disabled={busy}
          onChange={(e) => {
            void onFiles(e.currentTarget.files);
            e.currentTarget.value = "";
          }}
          data-testid="import-input"
        />
        {busy ? "取り込み中…" : "CSV ファイルを選ぶ（複数可）"}
      </label>
      <ul className="results" data-testid="import-results">
        {results.map((r, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 結果は追記のみ
          <li key={i} className={r.ok ? "ok" : "ng"}>
            <strong>{r.fileName}</strong>
            {r.ok ? (
              <>
                <span>
                  {r.summary.sourceLabel}: 新規 {r.summary.newCount} 件 / 既存 {r.summary.existingCount} 件 /
                  エラー {r.summary.errorCount} 件
                </span>
                {r.summary.errors.length > 0 && (
                  <ul className="errors">
                    {r.summary.errors.slice(0, 20).map((e) => (
                      <li key={e.line}>
                        {e.line} 行目: {e.message}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <span>{r.message}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
