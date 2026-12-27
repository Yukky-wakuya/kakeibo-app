import { useCallback, useEffect, useState } from "react";

/** 非同期の読み込み。deps またはアプリ全体の revision が変わると再取得する */
export function useData<T>(load: () => Promise<T>, deps: readonly unknown[]) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 呼び出し側が deps を管理する
  useEffect(() => {
    let alive = true;
    load().then(
      (d) => {
        if (alive) {
          setData(d);
          setError(null);
        }
      },
      (e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      alive = false;
    };
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, reload };
}
