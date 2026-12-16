import { useCallback, useEffect, useMemo, useState } from "react";
import { errorMessage } from "./format";
import { RevisionContext } from "./revision";
import { createServices, type Services, ServicesContext } from "./services";
import { CategoriesView } from "./views/CategoriesView";
import { ChartsView } from "./views/ChartsView";
import { ExportView } from "./views/ExportView";
import { FormatsView } from "./views/FormatsView";
import { ImportView } from "./views/ImportView";
import { PairsView } from "./views/PairsView";
import { PersonsView } from "./views/PersonsView";
import { ReconcileView } from "./views/ReconcileView";
import { SummaryView } from "./views/SummaryView";
import { TransactionsView } from "./views/TransactionsView";
import { ZaimView } from "./views/ZaimView";

const PAGES = [
  { id: "transactions", label: "取引一覧", view: TransactionsView },
  { id: "summary", label: "月次集計", view: SummaryView },
  { id: "charts", label: "グラフ", view: ChartsView },
  { id: "import", label: "取り込み", view: ImportView },
  { id: "formats", label: "取込形式", view: FormatsView },
  { id: "reconcile", label: "照合", view: ReconcileView },
  { id: "pairs", label: "重複・振替", view: PairsView },
  { id: "persons", label: "負担者・ルール", view: PersonsView },
  { id: "categories", label: "カテゴリ", view: CategoriesView },
  { id: "export", label: "書き出し", view: ExportView },
  { id: "zaim", label: "Zaim 連携", view: ZaimView },
] as const;

type PageId = (typeof PAGES)[number]["id"];

export function App() {
  const [services, setServices] = useState<Services | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [page, setPage] = useState<PageId>("transactions");
  const [revision, setRevision] = useState(0);
  const bump = useCallback(() => setRevision((r) => r + 1), []);
  const revisionValue = useMemo(() => ({ revision, bump }), [revision, bump]);

  useEffect(() => {
    createServices().then(setServices, (e: unknown) => setFatal(errorMessage(e)));
  }, []);

  if (fatal) return <div className="fatal">起動に失敗しました: {fatal}</div>;
  if (!services) return <div className="loading">読み込み中…</div>;

  const Current = PAGES.find((p) => p.id === page)?.view ?? TransactionsView;
  return (
    <ServicesContext.Provider value={services}>
      <RevisionContext.Provider value={revisionValue}>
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
      </RevisionContext.Provider>
    </ServicesContext.Provider>
  );
}
