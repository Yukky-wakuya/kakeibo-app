import { useCallback, useEffect, useMemo, useState } from "react";
import { errorMessage } from "./format";
import { NavigateContext } from "./navigation";
import { RevisionContext } from "./revision";
import { createServices, type Services, ServicesContext } from "./services";
import { AccountsView } from "./views/AccountsView";
import { CategoriesView } from "./views/CategoriesView";
import { ChartsView } from "./views/ChartsView";
import { DashboardView } from "./views/DashboardView";
import { ExportView } from "./views/ExportView";
import { FormatsView } from "./views/FormatsView";
import { ImportView } from "./views/ImportView";
import { PairsView } from "./views/PairsView";
import { ReconcileView } from "./views/ReconcileView";
import { SummaryView } from "./views/SummaryView";
import { TransactionsView } from "./views/TransactionsView";
import { ZaimView } from "./views/ZaimView";

const PAGES = [
  { id: "dashboard", label: "ダッシュボード", view: DashboardView },
  { id: "transactions", label: "取引一覧", view: TransactionsView },
  { id: "summary", label: "月次集計", view: SummaryView },
  { id: "charts", label: "グラフ", view: ChartsView },
  { id: "accounts", label: "口座", view: AccountsView },
  { id: "import", label: "取り込み", view: ImportView },
  { id: "formats", label: "取込形式", view: FormatsView },
  { id: "reconcile", label: "照合", view: ReconcileView },
  { id: "pairs", label: "重複・振替", view: PairsView },
  { id: "categories", label: "カテゴリ", view: CategoriesView },
  { id: "export", label: "書き出し", view: ExportView },
  { id: "zaim", label: "Zaim 連携", view: ZaimView },
] as const;

type PageId = (typeof PAGES)[number]["id"];

export function App() {
  const [services, setServices] = useState<Services | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [page, setPage] = useState<PageId>("dashboard");
  const [revision, setRevision] = useState(0);
  const bump = useCallback(() => setRevision((r) => r + 1), []);
  const revisionValue = useMemo(() => ({ revision, bump }), [revision, bump]);
  const navigate = useCallback((id: string) => {
    if (PAGES.some((p) => p.id === id)) setPage(id as PageId);
  }, []);

  useEffect(() => {
    createServices().then(setServices, (e: unknown) => setFatal(errorMessage(e)));
  }, []);

  if (fatal) return <div className="fatal">起動に失敗しました: {fatal}</div>;
  if (!services) return <div className="loading">読み込み中…</div>;

  const Current = PAGES.find((p) => p.id === page)?.view ?? DashboardView;
  return (
    <ServicesContext.Provider value={services}>
      <RevisionContext.Provider value={revisionValue}>
        <NavigateContext.Provider value={navigate}>
          <div className="layout">
            <nav className="sidebar">
              <div className="brand">
                Oiko<span>家計簿</span>
              </div>
              {PAGES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={p.id === page ? "nav active" : "nav"}
                  onClick={() => setPage(p.id)}
                  data-page={p.id}
                >
                  {p.label}
                </button>
              ))}
            </nav>
            <main className="content">
              <Current />
            </main>
          </div>
        </NavigateContext.Provider>
      </RevisionContext.Provider>
    </ServicesContext.Provider>
  );
}
