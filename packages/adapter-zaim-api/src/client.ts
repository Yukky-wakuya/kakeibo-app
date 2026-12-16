import { authorizationHeader, percentEncode, randomNonce } from "./oauth1";
import type { ZaimAccount, ZaimCategory, ZaimGenre, ZaimMasters, ZaimMoney } from "./types";

export const ZAIM_API = "https://api.zaim.net/v2";
export const ZAIM_AUTHORIZE = "https://auth.zaim.net/users/auth";

export interface HttpRequest {
  method: "GET" | "POST";
  url: string;
  headers: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  body: string;
}

/** HTTP の送信口。アプリでは tauri-plugin-http、テストでは模擬を渡す */
export type HttpPort = (request: HttpRequest) => Promise<HttpResponse>;

export interface ZaimCredentials {
  consumerKey: string;
  consumerSecret: string;
  token?: string;
  tokenSecret?: string;
}

export interface TokenPair {
  token: string;
  tokenSecret: string;
}

export class ZaimApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ZaimApiError";
  }
}

const PAGE_LIMIT = 100;

function describeError(status: number, body: string): string {
  let detail = body.slice(0, 200);
  try {
    const json = JSON.parse(body) as { message?: string; error?: string };
    detail = json.message ?? json.error ?? detail;
  } catch {
    // JSON でなければ本文の先頭をそのまま使う
  }
  if (status === 401 && /consumer/i.test(detail)) {
    return `Zaim がアプリを認識できません。コンシューマキーとシークレットを確認してください（${detail}）`;
  }
  if (status === 401) return `Zaim の認証に失敗しました。接続し直してください（${detail}）`;
  return `Zaim API がエラーを返しました（HTTP ${status}: ${detail}）`;
}

export class ZaimApiClient {
  constructor(
    private readonly http: HttpPort,
    private readonly credentials: ZaimCredentials,
    private readonly clock: { nonce: () => string; timestamp: () => string } = {
      nonce: randomNonce,
      timestamp: () => String(Math.floor(Date.now() / 1000)),
    },
  ) {}

  private async send(
    method: "GET" | "POST",
    url: string,
    params: Record<string, string>,
    auth: { token?: string; tokenSecret?: string; oauthExtra?: Record<string, string> } = {
      token: this.credentials.token,
      tokenSecret: this.credentials.tokenSecret,
    },
  ): Promise<string> {
    const header = await authorizationHeader({
      method,
      url,
      params,
      consumerKey: this.credentials.consumerKey,
      consumerSecret: this.credentials.consumerSecret,
      token: auth.token,
      tokenSecret: auth.tokenSecret,
      oauthExtra: auth.oauthExtra,
      nonce: this.clock.nonce(),
      timestamp: this.clock.timestamp(),
    });
    const encoded = Object.entries(params)
      .map(([k, v]) => `${percentEncode(k)}=${percentEncode(v)}`)
      .join("&");
    const response = await this.http({
      method,
      url: method === "GET" && encoded ? `${url}?${encoded}` : url,
      headers: {
        Authorization: header,
        ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      },
      body: method === "POST" ? encoded : undefined,
    });
    if (response.status < 200 || response.status >= 300) {
      throw new ZaimApiError(response.status, describeError(response.status, response.body));
    }
    return response.body;
  }

  private async json<T>(
    method: "GET" | "POST",
    path: string,
    params: Record<string, string> = {},
  ): Promise<T> {
    const body = await this.send(method, `${ZAIM_API}${path}`, params);
    try {
      return JSON.parse(body) as T;
    } catch {
      throw new ZaimApiError(200, "Zaim API の応答を読み取れませんでした");
    }
  }

  // ---------- 認可 ----------

  async requestToken(callback: string): Promise<TokenPair> {
    const body = await this.send(
      "POST",
      `${ZAIM_API}/auth/request`,
      {},
      { oauthExtra: { oauth_callback: callback } },
    );
    return parseTokenResponse(body);
  }

  authorizeUrl(requestToken: string): string {
    return `${ZAIM_AUTHORIZE}?oauth_token=${percentEncode(requestToken)}`;
  }

  async accessToken(request: TokenPair, verifier: string): Promise<TokenPair> {
    const body = await this.send(
      "POST",
      `${ZAIM_API}/auth/access`,
      {},
      { token: request.token, tokenSecret: request.tokenSecret, oauthExtra: { oauth_verifier: verifier } },
    );
    return parseTokenResponse(body);
  }

  // ---------- 読み取り ----------

  async verifyUser(): Promise<{ name: string }> {
    const r = await this.json<{ me?: { name?: string; login?: string } }>("GET", "/home/user/verify");
    return { name: r.me?.name || r.me?.login || "（名前なし）" };
  }

  /** 期間内の記録をすべて取得する（ページ送り） */
  async listMoney(range: { startDate: string; endDate: string }): Promise<ZaimMoney[]> {
    const all: ZaimMoney[] = [];
    for (let page = 1; page < 1000; page++) {
      const r = await this.json<{ money?: ZaimMoney[] }>("GET", "/home/money", {
        mapping: "1",
        start_date: range.startDate,
        end_date: range.endDate,
        limit: String(PAGE_LIMIT),
        page: String(page),
      });
      const list = r.money ?? [];
      all.push(...list);
      if (list.length < PAGE_LIMIT) break;
    }
    return all;
  }

  async masters(): Promise<ZaimMasters> {
    const [c, g, a] = [
      await this.json<{ categories?: ZaimCategory[] }>("GET", "/home/category", { mapping: "1" }),
      await this.json<{ genres?: ZaimGenre[] }>("GET", "/home/genre", { mapping: "1" }),
      await this.json<{ accounts?: ZaimAccount[] }>("GET", "/home/account", { mapping: "1" }),
    ];
    return { categories: c.categories ?? [], genres: g.genres ?? [], accounts: a.accounts ?? [] };
  }

  // ---------- 書き込み ----------

  /** 記録を 1 件作り、Zaim の記録 ID を返す */
  async createMoney(mode: "payment" | "income", params: Record<string, string>): Promise<number> {
    const r = await this.json<{ money?: { id?: number } }>("POST", `/home/money/${mode}`, {
      mapping: "1",
      ...params,
    });
    const id = r.money?.id;
    if (typeof id !== "number") throw new ZaimApiError(200, "Zaim API の応答に記録 ID がありません");
    return id;
  }
}

function parseTokenResponse(body: string): TokenPair {
  const p = new URLSearchParams(body);
  const token = p.get("oauth_token");
  const tokenSecret = p.get("oauth_token_secret");
  if (!token || !tokenSecret) throw new ZaimApiError(200, "Zaim からトークンを受け取れませんでした");
  return { token, tokenSecret };
}

/** 許可後にブラウザで表示された URL、または verifier そのものから oauth_verifier を取り出す */
export function extractVerifier(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  const match = /[?&#]oauth_verifier=([^&#\s]+)/.exec(text);
  if (match) return decodeURIComponent(match[1] as string);
  return /^[A-Za-z0-9_-]+$/.test(text) ? text : null;
}
