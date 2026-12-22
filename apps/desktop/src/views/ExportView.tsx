import { save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import { useState } from "react";
import { errorMessage } from "../format";
import { useServices } from "../services";

export function ExportView() {
  const { repo, exporters } = useServices();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const exporter = exporters[0];

  async function onExport() {
    if (!exporter) return;
    try {
      const rows = await repo.listTransactions({
        from: from || undefined,
        to: to || undefined,
        sort: "import-order",
      });
      const path = await save({
        defaultPath: `oiko-zaim-${new Date().toISOString().slice(0, 10)}.${exporter.fileExtension}`,
        filters: [{ name: "CSV", extensions: [exporter.fileExtension] }],
      });
      if (!path) return;
      await writeFile(path, exporter.export(rows));
      setMessage(`${rows.length} 件を書き出しました: ${path}`);
    } catch (e) {
      setMessage(`書き出しに失敗しました: ${errorMessage(e)}`);
    }
  }

  return (
    <section>
      <h1>書き出し</h1>
      <p className="hint">
        Zaim と同じ 16 列の
        CSV（UTF-8）で書き出します。取り込んだまま変更していない項目は元の値のまま出力します。
      </p>
      <div className="filters">
        <label>
          開始日 <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          終了日 <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button type="button" className="primary" onClick={() => void onExport()}>
          Zaim 形式で書き出す
        </button>
      </div>
      {message && <p className="notice">{message}</p>}
    </section>
  );
}
