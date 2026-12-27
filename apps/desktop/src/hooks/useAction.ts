import { useCallback, useState } from "react";
import { errorMessage } from "../format";
import { useRevision } from "./revision";

export interface ActionResult {
  ok: boolean;
  text: string;
}

/**
 * 保存などの操作の共通処理。実行中・結果・失敗の理由を持ち、終わったら全画面を読み直す。
 * task が文字列を返すと、それを結果として表示する。run は成功したかを返す（失敗しても投げない）
 */
export function useAction() {
  const { bump } = useRevision();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const run = useCallback(
    async (task: () => Promise<unknown>): Promise<boolean> => {
      setBusy(true);
      setResult(null);
      let ok = true;
      try {
        const message = await task();
        if (typeof message === "string") setResult({ ok: true, text: message });
      } catch (e) {
        ok = false;
        setResult({ ok: false, text: errorMessage(e) });
      }
      setBusy(false);
      bump();
      return ok;
    },
    [bump],
  );
  return { busy, result, run };
}

export type Run = ReturnType<typeof useAction>["run"];
