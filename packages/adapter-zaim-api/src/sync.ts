import { importFile, type LedgerRepository, type LedgerRow } from "@oiko/core";
import type { ZaimApiClient } from "./client";
import { bundleToBytes, ZaimApiImporter } from "./importer";
import type { PushPlan } from "./push";

export const ZAIM_PROVIDER = "zaim";

/** Zaim から期間内の記録を取得し、通常の取り込み処理（冪等・カテゴリ補完・ルール）に通す */
export async function pullFromZaim(
  client: ZaimApiClient,
  repo: LedgerRepository,
  range: { startDate: string; endDate: string },
) {
  const [money, masters, links] = [
    await client.listMoney(range),
    await client.masters(),
    await repo.listSyncLinks(ZAIM_PROVIDER),
  ];
  const bytes = bundleToBytes({ ...masters, money, exclude: links.map((l) => Number(l.remoteId)) });
  return importFile([new ZaimApiImporter()], repo, `Zaim API ${range.startDate}〜${range.endDate}`, bytes);
}

/** 書き戻しの対象: Zaim 以外から取り込んだ、集計に入っている支出・収入で、まだ書き戻していないもの */
export async function pushCandidates(
  repo: LedgerRepository,
  range: { from: string; to: string },
): Promise<LedgerRow[]> {
  const pushed = new Set((await repo.listSyncLinks(ZAIM_PROVIDER)).map((l) => l.transactionId));
  return (await repo.listTransactions({ from: range.from, to: range.to, sort: "import-order" })).filter(
    (r) =>
      !r.sourceKind.startsWith("zaim") &&
      (r.kind === "payment" || r.kind === "income") &&
      r.includeInTotals &&
      (r.link === null || r.link.counted) &&
      !pushed.has(r.id),
  );
}

export interface PushOutcome {
  pushed: number;
  error: string | null;
}

/** 計画のうち問題のないものを順に書き込む。失敗したらそこで止め、成功分は記録済みにする */
export async function pushToZaim(
  client: ZaimApiClient,
  repo: LedgerRepository,
  plans: readonly PushPlan[],
  onProgress?: (done: number) => void,
): Promise<PushOutcome> {
  let pushed = 0;
  for (const plan of plans) {
    if (!plan.params) continue;
    try {
      const id = await client.createMoney(plan.mode, plan.params);
      await repo.addSyncLink(ZAIM_PROVIDER, plan.row.id, String(id));
      pushed++;
      onProgress?.(pushed);
    } catch (e) {
      return { pushed, error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { pushed, error: null };
}
