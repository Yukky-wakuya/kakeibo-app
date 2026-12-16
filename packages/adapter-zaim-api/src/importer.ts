import { computeContentKey, type Importer, type NormalizedEntry, type ParseResult } from "@oiko/core";
import type { ZaimApiBundle } from "./types";

export const ZAIM_API_SOURCE_KIND = "zaim-api";

/** API で取得した記録をまとめた JSON を作る（取り込みは importFile に渡して行う） */
export function bundleToBytes(bundle: Omit<ZaimApiBundle, "format">): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ format: "oiko-zaim-api-v1", ...bundle }));
}

function readBundle(bytes: Uint8Array): ZaimApiBundle | null {
  if (bytes[0] !== 0x7b) return null; // "{"
  try {
    const json = JSON.parse(new TextDecoder().decode(bytes)) as Partial<ZaimApiBundle>;
    return json.format === "oiko-zaim-api-v1" && Array.isArray(json.money) ? (json as ZaimApiBundle) : null;
  } catch {
    return null;
  }
}

export class ZaimApiImporter implements Importer {
  readonly sourceKind = ZAIM_API_SOURCE_KIND;
  readonly sourceLabel = "Zaim（API）";

  canParse(bytes: Uint8Array): boolean {
    return readBundle(bytes) !== null;
  }

  async parse(bytes: Uint8Array): Promise<ParseResult> {
    const bundle = readBundle(bytes);
    if (!bundle)
      return { entries: [], errors: [{ line: 1, message: "Zaim API の取得結果として読めません" }] };
    const name = <T extends { id: number; name: string }>(list: T[], id: number) =>
      id ? (list.find((x) => x.id === id)?.name ?? null) : null;
    const exclude = new Set(bundle.exclude);
    const entries: NormalizedEntry[] = [];
    for (const [i, m] of bundle.money.entries()) {
      if ((m.active ?? 1) !== 1 || exclude.has(m.id)) continue;
      const categoryKind = m.mode === "payment" ? "expense" : m.mode === "income" ? "income" : null;
      const from = name(bundle.accounts, m.from_account_id);
      const to = name(bundle.accounts, m.to_account_id);
      const category = categoryKind ? name(bundle.categories, m.category_id) : null;
      const genre = categoryKind === "expense" ? name(bundle.genres, m.genre_id) : null;
      entries.push({
        // Zaim の記録 ID を同一性にする（API 側で編集されても同じ記録とみなす）
        contentKey: await computeContentKey(["zaim-money", String(m.id)]),
        occurrence: 1,
        payload: [
          String(m.id),
          m.mode,
          m.date,
          category ?? "",
          genre ?? "",
          from ?? "",
          to ?? "",
          m.name ?? "",
          m.comment ?? "",
          m.place ?? "",
          String(m.amount),
        ],
        line: i + 1,
        kind: m.mode,
        date: m.date.slice(0, 10),
        amount: m.amount,
        fromAccount: from,
        toAccount: to,
        categoryKind,
        category,
        subcategory: genre,
        item: m.name ?? "",
        memo: m.comment ?? "",
        store: m.place ?? "",
        currency: "JPY",
        originalAmount: m.amount,
        includeInTotals: true,
      });
    }
    return { entries, errors: [] };
  }
}
