export type SiteId = "rakuten-bank" | "rakuten-card";

export interface Site {
  id: SiteId;
  name: string;
  /** ログイン後に順に開いて CSV を取るページ。空なら画面のリンク（入出金明細）をたどる */
  pages: readonly string[];
}

const CARD = "https://www.rakuten-card.co.jp/e-navi/members/statement/index.xhtml";

/** 最初に開くページと、操作を許すサイトは Rust 側（sync/mod.rs）で決める */
export const SITES: readonly Site[] = [
  { id: "rakuten-card", name: "楽天カード", pages: [`${CARD}?tabNo=0`, `${CARD}?tabNo=1`] },
  { id: "rakuten-bank", name: "楽天銀行", pages: [] },
];
