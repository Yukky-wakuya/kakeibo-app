import { useCallback, useEffect, useMemo, useState } from "react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Sidebar } from "./components/Sidebar";
import { reportDue } from "./flows/report";
import { syncDue } from "./flows/sync";
import { errorMessage } from "./format";
import { RevisionContext } from "./hooks/revision";
import { NavigateContext, restoreOrder } from "./navigation";
import { createServices, isTestDatabase, type Services, ServicesContext } from "./services";
import { AccountsView } from "./views/AccountsView";
import { AiView } from "./views/AiView";
import { CategoriesView } from "./views/CategoriesView";
import { ChartsView } from "./views/ChartsView";
import { DashboardView } from "./views/DashboardView";
import { FormatsView } from "./views/FormatsView";
import { ImportView } from "./views/ImportView";
import { PairsView } from "./views/PairsView";
import { ReportView } from "./views/ReportView";
import { ReconcileView } from "./views/reconcile/ReconcileView";
import { SummaryView } from "./views/SummaryView";
import { SyncView } from "./views/SyncView";
import { TransactionsView } from "./views/TransactionsView";

const PAGES = [
  { id: "dashboard", label: "ダッシュボード", view: DashboardView },
  { id: "transactions", label: "取引一覧", view: TransactionsView },
  { id: "summary", label: "月次集計", view: SummaryView },
  { id: "categories", label: "カテゴリ", view: CategoriesView },
  { id: "charts", label: "グラフ", view: ChartsView },
  { id: "accounts", label: "口座", view: AccountsView },
  { id: "import", label: "取り込み", view: ImportView },
  { id: "sync", label: "自動取得", view: SyncView },
  { id: "formats", label: "取込形式", view: FormatsView },
  { id: "reconcile", label: "照合", view: ReconcileView },
  { id: "pairs", label: "重複・振替", view: PairsView },
  { id: "ai", label: "AI 分類", view: AiView },
  { id: "report", label: "週間レポート", view: ReportView },
] as const;

type PageId = (typeof PAGES)[number]["id"];
const PAGE_IDS = PAGES.map((p) => p.id);
const NAV_ORDER = "nav.order";

export function App() {
  const [services, setServices] = useState<Services | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [page, setPage] = useState<PageId>("dashboard");
  const [order, setOrder] = useState<PageId[]>(PAGE_IDS);
  const [revision, setRevision] = useState(0);
  const bump = useCallback(() => setRevision((r) => r + 1), []);
  const revisionValue = useMemo(() => ({ revision, bump }), [revision, bump]);
  const navigate = useCallback((id: string) => {
    if (PAGES.some((p) => p.id === id)) setPage(id as PageId);
  }, []);

  useEffect(() => {
    (async () => {
      const s = await createServices();
      setOrder(restoreOrder(await s.repo.getSetting(NAV_ORDER), PAGE_IDS));
      setServices(s);
    })().catch((e: unknown) => setFatal(errorMessage(e)));
  }, []);

  // 起動時と、起動したまま日付が変わったときに、その日の自動取得を行い、続けて週間レポートを送る
  useEffect(() => {
    if (!services || isTestDatabase()) return;
    const check = async () => {
      for (const task of [syncDue, reportDue])
        await task(services.repo).then(
          (ran) => ran && bump(),
          (e: unknown) => console.error(e),
        );
    };
    void check();
    const timer = setInterval(() => void check(), 30 * 60_000);
    return () => clearInterval(timer);
  }, [services, bump]);

  // 手で取り込んだときも、その場で週間レポートを確かめる
  useEffect(() => {
    if (!services || revision === 0) return;
    reportDue(services.repo).then(
      (ran) => ran && bump(),
      (e: unknown) => console.error(e),
    );
  }, [services, revision, bump]);

  if (fatal) return <div className="fatal">起動に失敗しました: {fatal}</div>;
  if (!services) return <div className="loading">読み込み中…</div>;

  const Current = PAGES.find((p) => p.id === page)?.view ?? DashboardView;
  return (
    <ServicesContext.Provider value={services}>
      <RevisionContext.Provider value={revisionValue}>
        <NavigateContext.Provider value={navigate}>
          <div className="layout">
            <Sidebar
              items={order.map((id) => ({ id, label: PAGES.find((p) => p.id === id)?.label ?? id }))}
              current={page}
              onSelect={setPage}
              onReorder={(next) => {
                setOrder(next);
                void services.repo
                  .setSetting(NAV_ORDER, JSON.stringify(next))
                  .catch((e: unknown) => console.error(e));
              }}
            />
            <main className="content">
              <ErrorBoundary key={page}>
                <Current />
              </ErrorBoundary>
            </main>
          </div>
        </NavigateContext.Provider>
      </RevisionContext.Provider>
    </ServicesContext.Provider>
  );
}
