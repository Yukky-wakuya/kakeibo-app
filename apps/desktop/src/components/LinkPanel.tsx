import {
  type LedgerRow,
  type LinkKind,
  likelyCharge,
  type OverlapRole,
  type PartnerSuggestion,
  planLink,
  suggestPartners,
} from "@oiko/core";
import { useEffect, useState } from "react";
import { errorMessage, LINK_LABEL, yen } from "../format";
import { useRevision } from "../hooks/revision";
import type { Run } from "../hooks/useAction";
import { useData } from "../hooks/useData";
import { useServices } from "../services";
import { Feedback } from "./Feedback";

const KINDS: { kind: LinkKind; hint: string }[] = [
  {
    kind: "overlap",
    hint: "通販の明細とカードの請求のように、同じ支出が細かさを変えて記録されたもの。片方だけを集計に使います。",
  },
  { kind: "duplicate", hint: "同じ取引が 2 回記録されたもの。片方だけを集計に使います。" },
  {
    kind: "transfer",
    hint: "自分の口座の間でお金が動いただけのもの。収入・支出に数えません。相手の記録がなければ 1 件だけでもできます。",
  },
];

const ROLE_LABEL: Record<string, string> = {
  charge: "請求",
  detail: "明細",
  first: "先の記録",
  second: "後の記録",
  out: "出金",
  in: "入金",
};

interface Props {
  rows: LedgerRow[];
  busy: boolean;
  run: Run;
  onSelect: (rows: LedgerRow[]) => void;
}

function Line({ row }: { row: LedgerRow }) {
  const account = row.kind === "income" ? row.toAccount : row.fromAccount;
  return (
    <span className="link-line">
      <span className="muted">{row.date}</span>
      <span className="grow" title={`${row.store} ${row.item}`}>
        {row.item || row.store || row.memo || "（内容なし）"}
        <span className="muted">
          {" "}
          {account}・{row.sourceLabel}
        </span>
      </span>
      <span className="amount">
        {row.kind === "income" ? "+" : ""}
        {yen(row.amount)}
      </span>
    </span>
  );
}

/** 結びつけ済みの取引を選んだとき: 組の中身と、集計に使う側の変更・解除 */
function LinkedGroup({ row, busy, run, onSelect }: Omit<Props, "rows"> & { row: LedgerRow }) {
  const { repo } = useServices();
  const { revision } = useRevision();
  const link = row.link as NonNullable<LedgerRow["link"]>;
  const members = useData(
    () => repo.listTransactions({ linkId: link.id, sort: "import-order" }),
    [link.id, revision],
  );
  const list = members.data ?? [];
  const roles = [...new Set(list.map((r) => r.link?.role ?? ""))];
  const counted = list.find((r) => r.link?.counted)?.link?.role;
  return (
    <div data-testid="link-group">
      <strong>{LINK_LABEL[link.kind]}の組</strong>
      <Feedback loadError={members.error} />
      {list.map((r) => (
        <div key={r.id} className="link-row">
          <span className={r.link?.counted ? "badge" : "badge off"}>
            {ROLE_LABEL[r.link?.role ?? ""]}
            {r.link?.counted ? "（集計に使う）" : ""}
          </span>
          <Line row={r} />
        </div>
      ))}
      <div className="toolbar">
        {link.kind !== "transfer" &&
          roles
            .filter((role) => role !== counted)
            .map((role) => (
              <button
                key={role}
                type="button"
                disabled={busy}
                onClick={() => void run(() => repo.setLinkCountedRole(link.id, role))}
              >
                「{ROLE_LABEL[role]}」を集計に使う
              </button>
            ))}
        <button
          type="button"
          className="danger"
          disabled={busy}
          data-testid="link-delete"
          onClick={() =>
            void run(async () => {
              await repo.deleteLink(link.id);
              return "結びつけを解除しました";
            }).then((ok) => ok && onSelect([]))
          }
        >
          解除する
        </button>
        {link.kind === "transfer" && list.length === 1 && (
          <span className="muted">
            振替ルールに当てはまる取引は、ルールを消さないかぎり、次の取り込みでまた振替になります。
          </span>
        )}
      </div>
    </div>
  );
}

function NewGroup({ rows, busy, run, onSelect }: Props) {
  const { repo } = useServices();
  const { revision } = useRevision();
  const [kind, setKind] = useState<LinkKind>(guessKind(rows));
  const [main, setMain] = useState<number | undefined>();
  const [prefer, setPrefer] = useState<OverlapRole>("detail");
  const single = rows.length === 1 ? rows[0] : undefined;
  const found = useData(
    async () => ({ for: single?.id, list: single ? await suggestPartners(repo, single) : [] }),
    [single?.id, revision],
  );
  // 選び直した直後に、前の取引の候補を出さない
  const suggestions = found.data?.for === single?.id ? found.data?.list : undefined;

  // 選び方が変わったら、種類と請求・集計に使う側を推測し直す
  const ids = rows.map((r) => r.id).join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 選んだ取引が変わったときだけ
  useEffect(() => {
    setKind(guessKind(rows));
    setMain(undefined);
  }, [ids]);

  const mainId = main ?? (kind === "overlap" ? likelyCharge(rows) : Math.min(...rows.map((r) => r.id)));
  let problem: string | null = null;
  try {
    planLink(rows, { kind, mainId, prefer });
  } catch (e) {
    problem = errorMessage(e);
  }
  const charge = rows.find((r) => r.id === mainId);
  const rest = rows.filter((r) => r.id !== mainId).reduce((s, r) => s + r.amount, 0);
  const diff = kind !== "transfer" && !problem && charge ? charge.amount - rest : 0;

  return (
    <>
      {single && (
        <div data-testid="partners">
          <strong>相手の候補</strong>
          {suggestions?.length === 0 && (
            <p className="muted">
              見つかりませんでした。一覧で相手の取引も選ぶと結びつけられます（検索や月を変えても、選んだものは残ります）。
            </p>
          )}
          <Feedback loadError={found.error} />
          {suggestions?.map((s) => (
            <div key={`${s.kind}-${s.partners.map((p) => p.id).join()}`} className="link-row">
              <span className="badge">{LINK_LABEL[s.kind]}</span>
              <div className="grow">
                {s.partners.map((p) => (
                  <Line key={p.id} row={p} />
                ))}
              </div>
              {s.ambiguous && (
                <span className="badge warn" title="同じ金額になる別の相手があります">
                  要確認
                </span>
              )}
              <button
                type="button"
                className="primary"
                disabled={busy}
                data-testid={`partner-${s.kind}`}
                onClick={() =>
                  void run(async () => {
                    await repo.createLink(
                      planLink([single, ...s.partners], { kind: s.kind, mainId: suggestedMain(single, s) }),
                    );
                    return `${LINK_LABEL[s.kind]}として結びつけました`;
                  }).then((ok) => ok && onSelect([]))
                }
              >
                {LINK_LABEL[s.kind]}にする
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="toolbar">
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            className={k.kind === kind ? "selected" : ""}
            aria-pressed={k.kind === kind}
            title={k.hint}
            onClick={() => {
              setKind(k.kind);
              setMain(undefined);
            }}
            data-testid={`link-kind-${k.kind}`}
          >
            {LINK_LABEL[k.kind]}
          </button>
        ))}
        <span className="muted">{KINDS.find((k) => k.kind === kind)?.hint}</span>
      </div>
      {rows.map((r) => (
        <div key={r.id} className="link-row">
          {kind !== "transfer" && rows.length > 1 && (
            <label>
              <input type="radio" name="link-main" checked={r.id === mainId} onChange={() => setMain(r.id)} />
              {kind === "overlap" ? "請求" : "集計に使う"}
            </label>
          )}
          <Line row={r} />
          <button type="button" className="link" onClick={() => onSelect(rows.filter((x) => x.id !== r.id))}>
            外す
          </button>
        </div>
      ))}
      <div className="toolbar">
        {kind === "overlap" && rows.length > 1 && (
          <select
            value={prefer}
            aria-label="照合で集計に使う側"
            onChange={(e) => setPrefer(e.target.value as OverlapRole)}
          >
            <option value="detail">明細を集計に使う（カテゴリが細かい）</option>
            <option value="charge">請求を集計に使う（実際の引落額）</option>
          </select>
        )}
        {diff !== 0 && <span className="badge warn">差額 {yen(diff)}</span>}
        <button
          type="button"
          className="primary"
          disabled={busy || problem !== null}
          data-testid="link-create"
          onClick={() =>
            void run(async () => {
              await repo.createLink(planLink(rows, { kind, mainId, prefer }));
              return `${rows.length} 件を${LINK_LABEL[kind]}にしました`;
            }).then((ok) => ok && onSelect([]))
          }
        >
          選んだ {rows.length} 件を{LINK_LABEL[kind]}にする
        </button>
        {single?.store && kind === "transfer" && !problem && (
          <button
            type="button"
            disabled={busy}
            title="同じ文字をお店に含む取引を、これからの取り込みでも振替にします"
            onClick={() =>
              void run(async () => {
                await repo.createTransferRule({ storePattern: single.store, accountId: null });
                return `「${single.store}」を含む取引を、いつも振替にします（上の「振替ルール」で消せます）`;
              }).then((ok) => ok && onSelect([]))
            }
          >
            このお店はいつも振替にする
          </button>
        )}
        {problem && <span className="muted">{problem}</span>}
      </div>
    </>
  );
}

const accountName = (r: LedgerRow) => (r.kind === "income" ? r.toAccount : r.fromAccount);

function guessKind(rows: LedgerRow[]): LinkKind {
  const [a, b] = rows;
  if (!a || !b) return "transfer";
  if (rows.length > 2) return "overlap";
  if (a.kind !== b.kind) return "transfer";
  return a.amount === b.amount && accountName(a) === accountName(b) ? "duplicate" : "overlap";
}

/** 候補から 1 度で結びつけるとき、照合は選んだ取引を請求に、重複は先に取り込んだ方を集計に使う */
const suggestedMain = (row: LedgerRow, s: PartnerSuggestion) =>
  s.kind === "overlap" ? row.id : Math.min(row.id, ...s.partners.map((p) => p.id));

/** 取引一覧で選んだ取引を、照合・重複・振替として結びつける・解除する */
export function LinkPanel(props: Props) {
  const { rows, busy, run, onSelect } = props;
  const { repo } = useServices();
  const single = rows.length === 1 ? rows[0] : undefined;
  const linked = single?.link ? single : undefined;
  const kind = single?.kind;
  return (
    <aside className="link-panel card" aria-label="選んだ取引の結びつけ" data-testid="link-panel">
      <div className="toolbar">
        <h2 className="grow">{rows.length} 件を選択中</h2>
        {single?.store && (kind === "payment" || kind === "income") && single.exclusionRuleId === null && (
          <button
            type="button"
            disabled={busy}
            title="お店に同じ文字を含む取引を、これから取り込むものも含めて集計から外します"
            data-testid="exclude-store"
            onClick={() =>
              void run(async () => {
                await repo.createExclusionRule({
                  kind,
                  categoryId: null,
                  accountId: null,
                  storePattern: single.store,
                });
                return `「${single.store}」を含む取引を、いつも集計から外します（上の「除外ルール」で消せます）`;
              }).then((ok) => ok && onSelect([]))
            }
          >
            このお店をいつも集計から外す
          </button>
        )}
        <button type="button" onClick={() => onSelect([])} data-testid="link-clear">
          選択をやめる
        </button>
      </div>
      {linked ? <LinkedGroup key={linked.id} {...props} row={linked} /> : <NewGroup {...props} />}
    </aside>
  );
}
