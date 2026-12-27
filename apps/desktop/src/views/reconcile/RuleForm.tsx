import type { NewReconcileRule } from "@oiko/core";
import { useState } from "react";
import { PREFER_LABEL } from "./shared";

/** 照合ルールの作成・編集 */
export function RuleForm(props: {
  initial: NewReconcileRule;
  accounts: { id: number; name: string }[];
  onSubmit: (r: NewReconcileRule) => void;
  onCancel?: () => void;
}) {
  const [rule, setRule] = useState(props.initial);
  const set = <K extends keyof NewReconcileRule>(k: K, v: NewReconcileRule[K]) =>
    setRule({ ...rule, [k]: v });
  const accountSelect = (k: "detailAccountId" | "chargeAccountId") => (
    <select value={rule[k] || ""} onChange={(e) => set(k, Number(e.target.value))} data-testid={`rule-${k}`}>
      <option value="">口座を選ぶ</option>
      {props.accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
    </select>
  );
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit(rule);
      }}
    >
      <label>
        名前
        <input
          value={rule.name}
          onChange={(e) => set("name", e.target.value)}
          placeholder="例: Amazon とカード"
        />
      </label>
      <div className="field">明細側の口座（品目ごとの記録）{accountSelect("detailAccountId")}</div>
      <div className="field">請求側の口座（カードなど）{accountSelect("chargeAccountId")}</div>
      <label>
        請求のお店に含まれる文字（空ならすべて）
        <input
          value={rule.chargeStorePattern}
          onChange={(e) => set("chargeStorePattern", e.target.value)}
          placeholder="例: Amazon.co.jp"
          data-testid="rule-pattern"
        />
      </label>
      <label>
        日付の許容幅（前後の日数）
        <input
          type="number"
          min={0}
          max={60}
          value={rule.windowDays}
          onChange={(e) => set("windowDays", Number(e.target.value))}
        />
      </label>
      <label>
        重なったとき
        <select
          value={rule.prefer}
          onChange={(e) => set("prefer", e.target.value as NewReconcileRule["prefer"])}
        >
          <option value="detail">{PREFER_LABEL.detail}（カテゴリが細かい）</option>
          <option value="charge">{PREFER_LABEL.charge}（実際の引落額）</option>
        </select>
      </label>
      <div className="toolbar">
        <button type="submit" className="primary" data-testid="rule-save">
          保存
        </button>
        {props.onCancel && (
          <button type="button" onClick={props.onCancel}>
            取消
          </button>
        )}
      </div>
    </form>
  );
}
