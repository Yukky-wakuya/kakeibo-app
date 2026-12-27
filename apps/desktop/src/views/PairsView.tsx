import {
  type LedgerRow,
  type Link,
  linkDuplicate,
  linkTransfer,
  type PairSuggestion,
  suggestDuplicates,
  suggestTransfers,
} from "@oiko/core";
import { useMemo, useState } from "react";
import { Feedback } from "../components/Feedback";
import { withChecked, yen } from "../format";
import { useRevision } from "../hooks/revision";
import { useAction } from "../hooks/useAction";
import { useData } from "../hooks/useData";
import { useServices } from "../services";

function RowLine({ row }: { row: LedgerRow }) {
  const account = row.kind === "income" ? row.toAccount : row.fromAccount;
  return (
    <div className="line">
      <span className="muted">{row.date}</span>
      <span className="grow" title={`${row.store} ${row.item}`}>
        {row.store || row.item || "（内容なし）"}
        <span className="muted">
          {" "}
          {account} ・{row.sourceLabel}
        </span>
      </span>
      <span className="amount">{yen(row.amount)}</span>
    </div>
  );
}

/** 候補の一覧と確定（重複・振替で共通） */
function Candidates(props: {
  kind: "duplicate" | "transfer";
  defaultWindow: number;
  search: (windowDays: number) => Promise<PairSuggestion[]>;
  confirm: (s: PairSuggestion) => Promise<unknown>;
  labels: [string, string];
}) {
  const { busy, result, run } = useAction();
  const [windowDays, setWindowDays] = useState(props.defaultWindow);
  const [found, setFound] = useState<PairSuggestion[] | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());

  const search = async () => {
    const list = await props.search(windowDays);
    setFound(list);
    setChecked(new Set(list.filter((s) => !s.ambiguous).map((s) => s.first.id)));
    return list.length === 0 ? "候補はありませんでした。" : undefined;
  };

  return (
    <>
      <div className="toolbar">
        <span className="muted">日付の差</span>
        <input
          type="number"
          min={0}
          max={31}
          value={windowDays}
          onChange={(e) => setWindowDays(Number(e.target.value))}
          style={{ width: 64 }}
        />
        <span className="muted">日以内</span>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(search)}
          data-testid={`${props.kind}-search`}
        >
          候補を探す
        </button>
        {found && found.length > 0 && (
          <button
            type="button"
            className="primary"
            disabled={busy || checked.size === 0}
            data-testid={`${props.kind}-confirm`}
            onClick={() =>
              void run(async () => {
                const chosen = found.filter((s) => checked.has(s.first.id));
                for (const s of chosen) await props.confirm(s);
                setFound(null);
                return `${chosen.length} 組を結びつけました。`;
              })
            }
          >
            選んだ {checked.size} 組を結びつける
          </button>
        )}
      </div>
      <Feedback result={result} />
      {found?.map((s) => (
        <div key={s.first.id} className="match" data-testid={`${props.kind}-suggestion`}>
          <input
            type="checkbox"
            checked={checked.has(s.first.id)}
            onChange={(e) => setChecked(withChecked(checked, s.first.id, e.target.checked))}
          />
          <div className="side">
            <h3>
              {props.labels[0]}{" "}
              {s.ambiguous && (
                <span className="badge warn" title="同じ条件の別の相手があります">
                  要確認
                </span>
              )}
            </h3>
            <RowLine row={s.first} />
          </div>
          <div className="side">
            <h3>{props.labels[1]}</h3>
            <RowLine row={s.second} />
          </div>
        </div>
      ))}
    </>
  );
}

function LinkedList({ links, rows }: { links: Link[]; rows: Map<number, LedgerRow> }) {
  const { repo } = useServices();
  const { result, run } = useAction();
  if (links.length === 0) return <p className="muted">まだありません。</p>;
  return (
    <div>
      <Feedback result={result} />
      {links.map((l) => {
        const members = l.members
          .map((m) => ({ m, row: rows.get(m.transactionId) }))
          .filter((x): x is { m: (typeof l.members)[number]; row: LedgerRow } => x.row !== undefined);
        return (
          <div key={l.id} className="match">
            <div>
              {l.kind === "duplicate" ? (
                <select
                  value={l.countedRole}
                  onChange={(e) => {
                    const role = e.target.value;
                    void run(() => repo.setLinkCountedRole(l.id, role));
                  }}
                  title="集計に使う側"
                >
                  {members.map(({ m, row }) => (
                    <option key={m.role} value={m.role}>
                      {row.sourceLabel} を使う
                    </option>
                  ))}
                </select>
              ) : (
                <span className="badge off">収入・支出に数えない</span>
              )}
              <div className="toolbar">
                <button type="button" className="link" onClick={() => void run(() => repo.deleteLink(l.id))}>
                  解除
                </button>
              </div>
            </div>
            {members.map(({ m, row }) => (
              <div key={m.role} className="side">
                <h3>{m.role === "out" ? "出金" : m.role === "in" ? "入金" : row.sourceLabel}</h3>
                <RowLine row={row} />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export function PairsView() {
  const { repo } = useServices();
  const { revision } = useRevision();
  const { result, run } = useAction();
  const data = useData(
    async () => ({
      accounts: await repo.listAccounts(),
      rules: await repo.listTransferRules(),
      links: await repo.listLinks(),
      rows: await repo.listTransactions({}),
    }),
    [revision],
  );
  const [pattern, setPattern] = useState("");
  const [accountId, setAccountId] = useState<number | null>(null);
  const rows = useMemo(() => new Map((data.data?.rows ?? []).map((r) => [r.id, r])), [data.data]);
  const links = data.data?.links ?? [];
  const accountName = (id: number | null) =>
    id === null ? "すべての口座" : (data.data?.accounts.find((a) => a.id === id)?.name ?? "?");

  return (
    <section>
      <h1>重複・振替</h1>
      <p className="hint">
        Zaim とカードの CSV
        の両方を取り込んだときの二重記録や、口座間の振替（引き出し・口座間の移動・カードの引き落とし）を
        見つけて、収入・支出の集計を正しくします。結びつけても元の記録は変わりません。
      </p>
      <Feedback result={result} loadError={data.error} />

      <div className="card">
        <h2>取込元をまたぐ重複</h2>
        <p className="muted">
          同じ口座・金額で取込元が違うものを探します。口座名が違うと見つからないため、取込形式の口座名を Zaim
          と同じにしてください。
        </p>
        <Candidates
          kind="duplicate"
          defaultWindow={2}
          labels={["先に取り込んだ方（既定で集計に使う）", "あとから取り込んだ方"]}
          search={(d) => suggestDuplicates(repo, d)}
          confirm={(s) => linkDuplicate(repo, { firstId: s.first.id, secondId: s.second.id })}
        />
        <h3>重複として結びつけた組</h3>
        <LinkedList links={links.filter((l) => l.kind === "duplicate")} rows={rows} />
      </div>

      <div className="card">
        <h2>口座間の振替</h2>
        <p className="muted">ある口座からの出金と、別の口座への同額の入金を探します。</p>
        <Candidates
          kind="transfer"
          defaultWindow={3}
          labels={["出金", "入金"]}
          search={(d) => suggestTransfers(repo, d)}
          confirm={(s) => linkTransfer(repo, { outId: s.first.id, inId: s.second.id })}
        />
        <h3>振替として結びつけた組</h3>
        <LinkedList links={links.filter((l) => l.kind === "transfer" && l.members.length > 1)} rows={rows} />
      </div>

      <div className="card">
        <h2>振替とみなすルール</h2>
        <p className="muted">
          カードの引き落としのように、相手側の記録がない振替を集計から外します。作成時と取り込みのたびに適用されます。
        </p>
        <ul className="list" data-testid="transfer-rules">
          {data.data?.rules.map((r) => (
            <li key={r.id}>
              <span className="grow">
                お店に「{r.storePattern}」を含む（{accountName(r.accountId)}）
                <span className="muted"> 該当 {r.applied} 件</span>
              </span>
              <button
                type="button"
                className="danger"
                onClick={() => void run(() => repo.deleteTransferRule(r.id))}
              >
                削除
              </button>
            </li>
          ))}
        </ul>
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => repo.createTransferRule({ storePattern: pattern, accountId })).then(
              (ok) => ok && setPattern(""),
            );
          }}
        >
          <input
            placeholder="お店に含まれる文字（例: カードサービス）"
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            data-testid="transfer-pattern"
          />
          <select
            value={accountId ?? ""}
            onChange={(e) => setAccountId(e.target.value === "" ? null : Number(e.target.value))}
          >
            <option value="">すべての口座</option>
            {data.data?.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <button type="submit" disabled={!pattern.trim()} data-testid="transfer-rule-add">
            追加
          </button>
        </form>
      </div>
    </section>
  );
}
