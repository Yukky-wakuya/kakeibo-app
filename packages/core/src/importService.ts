import type { ImportSummary } from "./model";
import type { Importer, LedgerRepository } from "./ports";

export class UnsupportedFormatError extends Error {
  constructor(fileName: string) {
    super(`「${fileName}」は対応している形式として認識できませんでした`);
    this.name = "UnsupportedFormatError";
  }
}

/** ファイルを適切な Importer で解析して帳簿に取り込み、カテゴリを補って振替ルールを適用する。 */
export async function importFile(
  importers: readonly Importer[],
  repo: LedgerRepository,
  fileName: string,
  bytes: Uint8Array,
): Promise<ImportSummary & { sourceLabel: string; categorized: number }> {
  const importer = importers.find((i) => i.canParse(bytes));
  if (!importer) throw new UnsupportedFormatError(fileName);
  const { entries, errors } = await importer.parse(bytes);
  const summary = await repo.importEntries({
    sourceKind: importer.sourceKind,
    sourceLabel: importer.sourceLabel,
    fileName,
    entries,
    errorCount: errors.length,
  });
  const categorized =
    summary.newCount > 0
      ? (await repo.applyCategoryRules()) + (await repo.fillCategoriesFromHistory(summary.batchId))
      : 0;
  if (summary.newCount > 0) await repo.applyTransferRules();
  return { ...summary, errors, sourceLabel: importer.sourceLabel, categorized };
}
