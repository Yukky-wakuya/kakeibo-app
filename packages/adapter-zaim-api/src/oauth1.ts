/** OAuth 1.0a（HMAC-SHA1）の署名。Web Crypto だけを使う純粋な実装 */

/** RFC 3986 のパーセントエンコード */
export const percentEncode = (s: string) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export interface SignInput {
  method: "GET" | "POST";
  /** クエリを含まない URL */
  url: string;
  /** クエリとフォーム本文のパラメータ（署名に含める） */
  params: Record<string, string>;
  consumerKey: string;
  consumerSecret: string;
  token?: string;
  tokenSecret?: string;
  /** oauth_callback / oauth_verifier など、追加の oauth_ パラメータ */
  oauthExtra?: Record<string, string>;
  nonce: string;
  timestamp: string;
}

export function signatureBaseString(method: string, url: string, params: Record<string, string>): string {
  const pairs = Object.entries(params)
    .map(([k, v]) => [percentEncode(k), percentEncode(v)] as const)
    .sort(([ak, av], [bk, bv]) => (ak === bk ? (av < bv ? -1 : av > bv ? 1 : 0) : ak < bk ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  return [method.toUpperCase(), percentEncode(url), percentEncode(pairs)].join("&");
}

async function hmacSha1Base64(key: string, text: string): Promise<string> {
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, enc.encode(text)));
  return btoa(String.fromCharCode(...sig));
}

/** Authorization ヘッダーの値を作る */
export async function authorizationHeader(input: SignInput): Promise<string> {
  const oauth: Record<string, string> = {
    oauth_consumer_key: input.consumerKey,
    oauth_nonce: input.nonce,
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: input.timestamp,
    oauth_version: "1.0",
    ...(input.token ? { oauth_token: input.token } : {}),
    ...input.oauthExtra,
  };
  const base = signatureBaseString(input.method, input.url, { ...input.params, ...oauth });
  const key = `${percentEncode(input.consumerSecret)}&${percentEncode(input.tokenSecret ?? "")}`;
  const signature = await hmacSha1Base64(key, base);
  const header = Object.entries({ ...oauth, oauth_signature: signature })
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${percentEncode(k)}="${percentEncode(v)}"`)
    .join(", ");
  return `OAuth ${header}`;
}

export function randomNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
