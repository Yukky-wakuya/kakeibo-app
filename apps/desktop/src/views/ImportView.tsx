import { useState } from "react";
import { type ImportOutcome, importAndClassify } from "../flows/importFlow";
import { errorMessage } from "../format";
import { useRevision } from "../hooks/revision";
import { useServices } from "../services";

type Result = { fileName: string } & ({ ok: true; summary: ImportOutcome } | { ok: false; message: string });

export function ImportView() {
  const { repo } = useServices();
  const { bump } = useRevision();
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[]>([]);

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    // 入力欄はこの後すぐ空にされるため、await の前に一覧を写しておく
    const list = Array.from(files);
    setBusy(true);
    const out: Result[] = [];
    for (const file of list) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        out.push({
          fileName: file.name,
          ok: true,
          summary: await importAndClassify(repo, file.name, bytes),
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
        Zaim・楽天カード・楽天銀行の CSV や、「取込形式」で登録した銀行・カードの CSV（UTF-8 / Shift_JIS）を
        選んでください。形式は自動で判別します。同じファイルや期間の重なるファイルを何度取り込んでも、取引は
        二重になりません。カテゴリのない明細には、同じお店の過去の分類を付け、初めてのお店だけ AI
        に聞きます（「AI 分類」で設定）。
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
                  {r.summary.categorized > 0 && ` / カテゴリを補った ${r.summary.categorized} 件`}
                  {r.summary.ai &&
                    r.summary.ai.asked > 0 &&
                    ` / AI がお店 ${r.summary.ai.asked} 件中 ${r.summary.ai.decided} 件を分類`}
                </span>
                {r.summary.aiError && (
                  <span className="errors">AI の分類はできませんでした: {r.summary.aiError}</span>
                )}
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
