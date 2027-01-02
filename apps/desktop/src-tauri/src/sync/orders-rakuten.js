// 楽天市場の購入履歴（一覧と、楽天市場・楽天ブックス・楽天ビックの詳細）を読む。住所・支払い方法は読まない。
(() => {
  if (location.protocol !== "https:" || !document.body || document.readyState === "loading")
    return { kind: "loading" };
  __COMMON__;
  const host = location.hostname;
  if (/^login\.|\.account\.rakuten\.com$|^grp\d*\.id\.rakuten/.test(host) || visiblePassword())
    return { kind: "login" };
  const body = lines(document.body);
  const ORDER_ID = /注文番号\s*:\s*([\w-]+)/;

  if (host === "order.my.rakuten.co.jp" && /\/order-list/.test(location.pathname)) {
    const links = [...document.querySelectorAll('a[aria-label="注文詳細"]')];
    const orders = links.flatMap((a) => {
      let card = a.parentElement;
      while (card && !/注文日\s*:/.test(text(card))) card = card.parentElement;
      // 2 件以上の注文を含むところまでたどったら、どの注文の日付か決められない
      if (!card || [...card.querySelectorAll('a[aria-label="注文詳細"]')].length > 1) return [];
      const t = text(card);
      const id = new URL(a.href).searchParams.get("order_number") ?? ORDER_ID.exec(t)?.[1];
      const date = dateOf(t.slice(t.search(/注文日\s*:/)));
      if (!id || !date) return [];
      return [
        {
          id,
          date,
          url: a.href,
          // 一覧の金額はクーポン・ポイントを引く前のことがあるため使わない
          total: null,
          titles: [],
          cancelled: CANCELLED.test(t),
        },
      ];
    });
    const empty = /(注文|購入|履歴|商品)[^\n]{0,12}(ありません|見つかりません)/.test(body);
    if (orders.length < links.length || (links.length === 0 && !empty)) return { kind: "other" };
    return {
      kind: "list",
      orders,
      hasNext: document.querySelector('button[aria-label="next"]:not([disabled])') !== null,
    };
  }

  const detail = (items, total, store) => ({
    kind: "detail",
    id: new URLSearchParams(location.search).get("order_number") ?? ORDER_ID.exec(body)?.[1] ?? "",
    total,
    items: items.filter((i) => i.name),
    store,
    cancelled: CANCELLED.test(body) && !total,
  });
  const count = (s) => Number(/\d+/.exec(s)?.[0] ?? 1);

  if (host === "books.rakuten.co.jp") {
    const row = [...document.querySelectorAll(".receipt-table__row")].find((e) => /^総合計/.test(text(e)));
    return detail(
      [...document.querySelectorAll(".item-detail")].map((e) => ({
        name: text(e.querySelector(".item-detail__title a")),
        price: yen(text(e.querySelector(".item-detail__price-num"))),
        quantity: count(text(e.querySelector(".item-detail__order-num"))),
      })),
      yen(text(row?.querySelector(".price"))),
      "楽天ブックス",
    );
  }
  const cell = (root, label) =>
    text(
      [...root.querySelectorAll("tr")]
        .find((r) => label.test(text(r.querySelector("th"))))
        ?.querySelector("td"),
    );
  if (host === "biccamera.rakuten.co.jp")
    return detail(
      [...document.querySelectorAll(".p-orderDelivery__productItem")].map((e) => ({
        name: text(e.querySelector(".p-orderDelivery__productTitle a")),
        price: yen(cell(e, /^単価/)),
        quantity: count(cell(e, /^数量/)),
      })),
      yen(cell(document, /^お?支払い?合計/)),
      "楽天ビック",
    );

  if (host === "order.my.rakuten.co.jp") {
    const cards = new Set();
    for (const marker of document.querySelectorAll("span")) {
      if (!/^数量\s*:$/.test(text(marker))) continue;
      let card = marker.parentElement;
      while (card && !card.querySelector("a[aria-label]")) card = card.parentElement;
      if (card) cards.add(card);
    }
    const label = [...document.querySelectorAll("span,h3,dt,th")].find((e) =>
      /^お?支払い?金額$/.test(text(e)),
    );
    let total = null;
    for (let e = label?.parentElement, i = 0; e && total === null && i < 5; e = e.parentElement, i++)
      total = yen(/([-−]?\s*\d[\d,]*)\s*円/.exec(text(e).replace(/^.*?お?支払い?金額/, ""))?.[1]);
    return detail(
      [...cards].map((e) => {
        const names = [...e.querySelectorAll("a[aria-label]")].map(text);
        return {
          name: names.find((n) => n && !/^(商品ページがありません|ショップ)/.test(n)) ?? "",
          price: yen(text(e.querySelector('[class*="number-display"][class*="size-s"]'))),
          quantity: count(/数量\s*:\s*(\d+)/.exec(text(e))?.[1] ?? "1"),
        };
      }),
      total,
      text(document.querySelector('a[href*="ph_shopname_link_click_detail"]')) || null,
    );
  }
  return { kind: "other" };
})();
