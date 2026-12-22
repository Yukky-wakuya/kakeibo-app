/** 生データの列値から同一性キー（SHA-256 の 16 進）を計算する */
export async function computeContentKey(payload: readonly string[]): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * 同じ contentKey が何回目に現れたかを付与する（1 始まり）。
 * 内容がまったく同じ別取引を区別しつつ、再取り込みでは同じ値になる。
 */
export function assignOccurrences<T extends { contentKey: string }>(
  items: readonly T[],
): (T & { occurrence: number })[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const n = (seen.get(item.contentKey) ?? 0) + 1;
    seen.set(item.contentKey, n);
    return { ...item, occurrence: n };
  });
}
