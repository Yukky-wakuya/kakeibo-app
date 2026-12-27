import type { ActionResult } from "../hooks/useAction";

/** 操作の結果と、データの読み込みに失敗した理由を表示する */
export function Feedback({
  result,
  loadError,
  testId,
}: {
  result?: ActionResult | null;
  loadError?: string | null;
  testId?: string;
}) {
  return (
    <>
      {loadError && (
        <p className="error" role="alert">
          読み込めませんでした: {loadError}
        </p>
      )}
      {result && (
        <p
          className={result.ok ? "notice" : "error"}
          role={result.ok ? "status" : "alert"}
          data-testid={testId}
        >
          {result.text}
        </p>
      )}
    </>
  );
}
