import type { HttpRequest, HttpResponse } from "../src/client";
import type { ZaimMasters, ZaimMoney } from "../src/types";

export const masters: ZaimMasters = {
  categories: [
    { id: 101, name: "食費", mode: "payment", active: 1 },
    { id: 102, name: "日用雑貨", mode: "payment", active: 1 },
    { id: 11, name: "給与所得", mode: "income", active: 1 },
    { id: 199, name: "使っていない", mode: "payment", active: -1 },
  ],
  genres: [
    { id: 10101, name: "食料品", category_id: 101, active: 1 },
    { id: 10102, name: "2人の食費", category_id: 101, active: 1 },
    { id: 10201, name: "消耗品", category_id: 102, active: 1 },
  ],
  accounts: [
    { id: 1, name: "財布", active: 1 },
    { id: 2, name: "楽天カード", active: 1 },
    { id: 3, name: "楽天銀行", active: 1 },
  ],
};

/** Zaim API の振る舞いを真似る模擬サーバー */
export function fakeZaim(initial: ZaimMoney[]) {
  const money = [...initial];
  const requests: HttpRequest[] = [];
  let nextId = 90000;
  const json = (body: unknown, status = 200): HttpResponse => ({ status, body: JSON.stringify(body) });
  const http = async (req: HttpRequest): Promise<HttpResponse> => {
    requests.push(req);
    const url = new URL(req.url);
    const auth = req.headers.Authorization ?? "";
    if (!auth.startsWith("OAuth ") || !auth.includes("oauth_signature="))
      return json({ message: "unsigned" }, 401);
    const path = url.pathname.replace("/v2", "");
    if (path === "/auth/request")
      return { status: 200, body: "oauth_token=rt&oauth_token_secret=rs&oauth_callback_confirmed=true" };
    if (path === "/auth/access") {
      return auth.includes('oauth_verifier="v123"') && auth.includes('oauth_token="rt"')
        ? { status: 200, body: "oauth_token=at&oauth_token_secret=as" }
        : json({ message: "bad verifier" }, 401);
    }
    if (!auth.includes('oauth_token="at"')) return json({ message: "Unauthorized" }, 401);
    if (path === "/home/user/verify") return json({ me: { name: "たろう" } });
    if (path === "/home/category") return json({ categories: masters.categories });
    if (path === "/home/genre") return json({ genres: masters.genres });
    if (path === "/home/account") return json({ accounts: masters.accounts });
    if (path === "/home/money" && req.method === "GET") {
      const q = url.searchParams;
      const start = q.get("start_date") ?? "";
      const end = q.get("end_date") ?? "9999";
      const limit = Number(q.get("limit"));
      const page = Number(q.get("page"));
      const inRange = money.filter((m) => m.date >= start && m.date <= end);
      return json({ money: inRange.slice((page - 1) * limit, page * limit), requested: Date.now() });
    }
    const write = /^\/home\/money\/(payment|income)$/.exec(path);
    if (write && req.method === "POST") {
      const form = new URLSearchParams(req.body ?? "");
      if (form.get("place") === "FAIL") return json({ message: "place is invalid" }, 400);
      const id = nextId++;
      money.push({
        id,
        mode: write[1] as "payment" | "income",
        date: form.get("date") ?? "",
        category_id: Number(form.get("category_id")),
        genre_id: Number(form.get("genre_id") ?? 0),
        from_account_id: Number(form.get("from_account_id") ?? 0),
        to_account_id: Number(form.get("to_account_id") ?? 0),
        amount: Number(form.get("amount")),
        comment: form.get("comment") ?? "",
        name: form.get("name") ?? "",
        place: form.get("place") ?? "",
        active: 1,
      });
      return json({ stamp: 1, money: { id, modified: "" } });
    }
    return json({ message: "not found" }, 404);
  };
  return { http, money, requests };
}

export const sampleMoney = (n: number, start = 1): ZaimMoney[] =>
  Array.from({ length: n }, (_, i) => ({
    id: start + i,
    mode: "payment",
    date: `2026-11-${String((i % 28) + 1).padStart(2, "0")}`,
    category_id: 101,
    genre_id: 10101,
    from_account_id: 2,
    to_account_id: 0,
    amount: 100 + i,
    comment: "",
    name: `品目${i}`,
    place: "スーパーみどり",
    active: 1,
  }));
