import {
  type CsvPreview,
  MappedCsvImporter,
  type MappingDefinition,
  PRESET_DEFINITIONS,
  previewCsv,
  validateDefinition,
} from "@oiko/adapter-mapped-csv";
import type { ParseResult } from "@oiko/core";
import { useEffect, useMemo, useState } from "react";
import { Feedback } from "../components/Feedback";
import { type LoadedDefinition, loadDefinitions } from "../flows/importers";
import { errorMessage, KIND_LABEL, yen } from "../format";
import { useRevision } from "../hooks/revision";
import { useAction } from "../hooks/useAction";
import { useData } from "../hooks/useData";
import { useServices } from "../services";

const ORIGIN_LABEL = { preset: "同梱", user: "自作", override: "同梱を変更" } as const;

const FIELDS = [
  { key: "date", label: "日付", required: true },
  { key: "store", label: "お店・摘要" },
  { key: "item", label: "品目" },
  { key: "memo", label: "メモ" },
  { key: "holder", label: "利用者（カード）" },
] as const;

function blank(): MappingDefinition {
  return {
    id: `custom-${Date.now().toString(36)}`,
    name: "",
    account: "",
    columns: { date: "", amount: "" },
    amountPositive: "expense",
    negative: "refund",
  };
}

/** 定義の編集画面。見本の CSV を読み込むと、列の候補と解釈結果のプレビューが出る */
function Editor(props: {
  initial: MappingDefinition;
  isNew: boolean;
  onSave: (d: MappingDefinition) => Promise<void>;
  onCancel: () => void;
}) {
  const [def, setDef] = useState<MappingDefinition>(props.initial);
  const [sample, setSample] = useState<{ name: string; bytes: Uint8Array; preview: CsvPreview } | null>(null);
  const [headerIndex, setHeaderIndex] = useState(0);
  const [result, setResult] = useState<(ParseResult & { recognized: boolean }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pair = def.columns.amount === undefined;
  const headers = sample?.preview.rows[headerIndex] ?? [];

  const setColumn = (key: keyof MappingDefinition["columns"], value: string) => {
    const columns = { ...def.columns, [key]: value };
    if (value === "" && key !== "date" && key !== "amount") delete columns[key];
    setDef({ ...def, columns });
  };

  const problems = useMemo(() => validateDefinition(def), [def]);

  // 見本があれば、定義を変えるたびに解釈結果を作り直す
  useEffect(() => {
    if (!sample || problems.length > 0) {
      setResult(null);
      return;
    }
    const importer = new MappedCsvImporter(def);
    let alive = true;
    importer.parse(sample.bytes).then(
      (r) => alive && setResult({ ...r, recognized: importer.canParse(sample.bytes) }),
      (e: unknown) => alive && setError(errorMessage(e)),
    );
    return () => {
      alive = false;
    };
  }, [def, sample, problems]);

  const columnInput = (key: keyof MappingDefinition["columns"], label: string) => (
    <label key={key}>
      {label}
      <input
        list="format-headers"
        value={def.columns[key] ?? ""}
        onChange={(e) => setColumn(key, e.target.value)}
        placeholder={headers.length ? "見出しを選ぶ" : "見出し名（/正規表現/ も可）"}
        data-testid={`col-${key}`}
      />
    </label>
  );

  return (
    <div className="card">
      <h2>{props.isNew ? "取込形式を作る" : `「${props.initial.name}」を編集`}</h2>
      <label className="dropzone">
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            if (!file) return;
            const bytes = new Uint8Array(await file.arrayBuffer());
            const preview = previewCsv(bytes);
            setSample({ name: file.name, bytes, preview });
            setHeaderIndex(preview.headerIndex);
          }}
          data-testid="format-sample"
        />
        {sample
          ? `見本: ${sample.name}（${sample.preview.encoding}）`
          : "見本の CSV を選ぶ（列の候補とプレビューが出ます）"}
      </label>
      <datalist id="format-headers">
        {headers.map((h) => (
          <option key={h} value={h} />
        ))}
      </datalist>

      {sample && (
        <>
          <div className="toolbar">
            <span className="muted">見出し行</span>
            <input
              type="number"
              min={1}
              max={sample.preview.rows.length}
              value={headerIndex + 1}
              onChange={(e) => setHeaderIndex(Math.max(0, Number(e.target.value) - 1))}
            />
            <span className="muted">行目（先頭 {sample.preview.rows.length} 行を表示）</span>
          </div>
          <div className="preview-table">
            <table className="breakdown">
              <tbody>
                {sample.preview.rows.slice(0, 8).map((r, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 見本の行は並びが固定
                  <tr key={i} className={i === headerIndex ? "header-row" : ""}>
                    <th>{i + 1}</th>
                    {r.map((c, j) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: 列の位置が意味を持つ
                      <td key={j}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="grid two">
        <div className="stack">
          <label>
            形式の名前
            <input
              value={def.name}
              onChange={(e) => setDef({ ...def, name: e.target.value })}
              placeholder="例: サンプル銀行 普通預金"
              data-testid="format-name"
            />
          </label>
          <label>
            登録する口座名（「口座」の画面や、重複・振替の候補探しで使う名前）
            <input
              value={def.account}
              onChange={(e) => setDef({ ...def, account: e.target.value })}
              placeholder="例: サンプル銀行"
              data-testid="format-account"
            />
          </label>
          {FIELDS.map((f) => columnInput(f.key, `${f.label}の列${"required" in f ? "（必須）" : ""}`))}
          {def.columns.holder !== undefined && (
            <label>
              本人とみなす利用者（カンマ区切り。それ以外はメモに「利用者: …」と残す）
              <input
                value={(def.holderSelf ?? []).join(",")}
                onChange={(e) =>
                  setDef({
                    ...def,
                    holderSelf: e.target.value
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
              />
            </label>
          )}
        </div>
        <div className="stack">
          <div className="field">
            金額の列
            <div className="toolbar">
              <label className="inline-choice">
                <input
                  type="radio"
                  checked={!pair}
                  onChange={() => {
                    const { outflow: _o, inflow: _i, ...rest } = def.columns;
                    setDef({ ...def, columns: { ...rest, amount: "" } });
                  }}
                />
                符号付きの 1 列
              </label>
              <label className="inline-choice">
                <input
                  type="radio"
                  checked={pair}
                  onChange={() => {
                    const { amount: _a, ...rest } = def.columns;
                    setDef({ ...def, columns: { ...rest, outflow: "", inflow: "" } });
                  }}
                  data-testid="amount-pair"
                />
                出金と入金の 2 列
              </label>
            </div>
          </div>
          {pair ? (
            <>
              {columnInput("outflow", "出金（支出）の列")}
              {columnInput("inflow", "入金（収入）の列")}
            </>
          ) : (
            <>
              {columnInput("amount", "金額の列")}
              <label>
                正の値の意味
                <select
                  value={def.amountPositive ?? "expense"}
                  onChange={(e) =>
                    setDef({ ...def, amountPositive: e.target.value as MappingDefinition["amountPositive"] })
                  }
                >
                  <option value="expense">支出（カードの利用額など）</option>
                  <option value="income">収入（銀行の入出金額など）</option>
                </select>
              </label>
              <label>
                負の値の扱い
                <select
                  value={def.negative ?? "refund"}
                  onChange={(e) =>
                    setDef({ ...def, negative: e.target.value as MappingDefinition["negative"] })
                  }
                >
                  <option value="refund">返金（マイナスの金額として記録）</option>
                  <option value="opposite">逆の種類（支出 ⇄ 収入）</option>
                </select>
              </label>
            </>
          )}
        </div>
      </div>

      {problems.length > 0 && (
        <ul className="errors">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {result && (
        <div data-testid="format-preview">
          <p className={result.recognized ? "notice" : "error"}>
            {result.recognized
              ? `この見本を「${def.name || "この形式"}」として判別できます。明細 ${result.entries.length} 件・エラー ${result.errors.length} 件。`
              : "この見本の見出し行に、指定した列がそろっていません。"}
          </p>
          <table className="breakdown">
            <tbody>
              {result.entries.slice(0, 10).map((e) => (
                <tr key={`${e.line}`}>
                  <td>{e.date}</td>
                  <td>{KIND_LABEL[e.kind]}</td>
                  <td>{e.store}</td>
                  <td className="muted">{[e.item, e.memo].filter(Boolean).join(" ")}</td>
                  <td className="amount">{yen(e.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.errors.length > 0 && (
            <ul className="errors">
              {result.errors.slice(0, 10).map((e) => (
                <li key={e.line}>
                  {e.line} 行目: {e.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <div className="toolbar">
        <button
          type="button"
          className="primary"
          disabled={problems.length > 0}
          onClick={() => void props.onSave(def).catch((e: unknown) => setError(errorMessage(e)))}
          data-testid="format-save"
        >
          保存
        </button>
        <button type="button" onClick={props.onCancel}>
          取消
        </button>
      </div>
    </div>
  );
}

export function FormatsView() {
  const { repo } = useServices();
  const { revision, bump } = useRevision();
  const { result: removed, run } = useAction();
  const data = useData(() => loadDefinitions(repo), [revision]);
  const [editing, setEditing] = useState<{ def: MappingDefinition; isNew: boolean } | null>(null);

  const save = async (d: MappingDefinition) => {
    await repo.saveImportDefinition({ id: d.id, name: d.name, body: JSON.stringify(d) });
    setEditing(null);
    bump();
  };
  const remove = (d: LoadedDefinition) => run(() => repo.deleteImportDefinition(d.definition.id));

  return (
    <section>
      <h1>取込形式</h1>
      <p className="hint">
        銀行・カードの CSV をどう読むかの定義です。Zaim の CSV
        は自動で判別されます。同梱の形式は口座名などを変えて 保存でき、変更を消すと同梱の状態に戻ります。
      </p>
      <Feedback result={removed} loadError={data.error} />
      {editing ? (
        <Editor
          key={editing.def.id}
          initial={editing.def}
          isNew={editing.isNew}
          onSave={save}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div className="card">
          <ul className="list" data-testid="format-list">
            {data.data?.map((d) => (
              <li key={d.definition.id}>
                <span className="grow">
                  <strong>{d.definition.name}</strong>
                  <span className="muted">
                    {" "}
                    口座「{d.definition.account}」・{ORIGIN_LABEL[d.origin]}
                  </span>
                  {d.problem && <span className="badge warn">{d.problem}</span>}
                </span>
                <button type="button" onClick={() => setEditing({ def: d.definition, isNew: false })}>
                  編集
                </button>
                {d.origin !== "preset" && (
                  <button type="button" className="danger" onClick={() => void remove(d)}>
                    {d.origin === "override" ? "同梱の状態に戻す" : "削除"}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="primary"
            onClick={() => setEditing({ def: blank(), isNew: true })}
            data-testid="format-new"
          >
            新しい取込形式を作る
          </button>
          <p className="muted">同梱: {PRESET_DEFINITIONS.map((p) => p.name).join("、")}</p>
        </div>
      )}
    </section>
  );
}
