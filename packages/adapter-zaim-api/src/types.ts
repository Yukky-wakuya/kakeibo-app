/** Zaim API（v2, mapping=1）の応答の型（使う項目のみ） */

export interface ZaimMoney {
  id: number;
  mode: "payment" | "income" | "transfer";
  date: string;
  category_id: number;
  genre_id: number;
  from_account_id: number;
  to_account_id: number;
  amount: number;
  comment: string;
  name: string;
  place: string;
  active?: number;
}

export interface ZaimCategory {
  id: number;
  name: string;
  mode: "payment" | "income";
  active: number;
}

export interface ZaimGenre {
  id: number;
  name: string;
  category_id: number;
  active: number;
}

export interface ZaimAccount {
  id: number;
  name: string;
  active: number;
}

export interface ZaimMasters {
  categories: ZaimCategory[];
  genres: ZaimGenre[];
  accounts: ZaimAccount[];
}

/** API から取得した記録を取り込みに渡すときの形（Importer が読む JSON） */
export interface ZaimApiBundle extends ZaimMasters {
  format: "oiko-zaim-api-v1";
  money: ZaimMoney[];
  /** Oiko から書き戻した記録の ID（取り込み直さない） */
  exclude: number[];
}
