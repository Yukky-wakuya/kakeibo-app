// Amazon の購入履歴（一覧と詳細）を読む。住所・支払い方法・カード番号は読まない。
(() => {
  if (location.protocol !== "https:" || !document.body || document.readyState === "loading")
    return { kind: "loading" };
  __COMMON__;
  const path = location.pathname;
  if (/^\/ap\//.test(path) || visiblePassword()) return { kind: "login" };
  const ORDER_ID = /\b\d{3}-\d{7}-\d{7}\b/;

  if (/order-details|\/summary\//.test(path)) {
    const id =
      ORDER_ID.exec(text(document.querySelector('[data-component="orderId"]')))?.[0] ??
      ORDER_ID.exec(location.search)?.[0] ??
      "";
    const items = [...document.querySelectorAll('[data-component="purchasedItems"] .a-fixed-left-grid')]
      .filter((e) => e.querySelector('[data-component="itemTitle"]'))
      .map((e) => {
        const price = e.querySelector('[data-component="unitPrice"]');
        return {
          name: text(e.querySelector('[data-component="itemTitle"]')),
          price: yen(text(price?.querySelector(".a-offscreen") ?? price)),
          quantity: Number(/\d+/.exec(text(e.querySelector(".od-item-view-qty")))?.[0] ?? 1),
        };
      });
    const rows = [
      ...document.querySelectorAll('[data-component="orderSubtotals"] .a-row, #od-subtotals .a-row'),
    ].map(text);
    // ポイント・ギフト券を引いた「ご請求額」を使う。「商品の小計」「注文合計」は引く前の額
    const row =
      rows.find((t) => /^ご?請求(額|金額)/.test(t)) ?? rows.find((t) => /^(ご?注文合計|総計|合計)/.test(t));
    return {
      kind: "detail",
      id,
      total: row ? yen(row.replace(/^[^:¥\d]*:?/, "")) : null,
      items,
      store: null,
      cancelled: CANCELLED.test(lines(document.body)) && (row === undefined || items.length === 0),
    };
  }

  if (/your-orders|order-history/.test(path)) {
    const cards = [...document.querySelectorAll(".order-card, .js-order-card")].filter(
      (e) => !e.parentElement?.closest(".order-card, .js-order-card"),
    );
    const orders = cards.flatMap((card) => {
      const t = text(card);
      // Kindle などのデジタル注文（D01-…）は番号の形が違い、ここでは読まない
      const id = (ORDER_ID.exec(text(card.querySelector(".yohtmlc-order-id"))) ?? ORDER_ID.exec(t))?.[0];
      const date = dateOf(t);
      if (!id || !date) return [];
      const total = /合計\s*[¥\\]\s*([\d,]+)/.exec(t)?.[1];
      return [
        {
          id,
          date,
          url: "",
          total: total ? yen(total) : null,
          titles: unique(
            [...card.querySelectorAll('.yohtmlc-product-title, a[href*="/dp/"], a[href*="/gp/product/"]')]
              .map(text)
              .filter((s) => !/^(再度購入|商品を表示|レビュー)/.test(s)),
          ),
          cancelled: CANCELLED.test(t) && !total,
        },
      ];
    });
    const digital = cards.some((c) => /\bD\d{2}-\d{7}-\d{7}\b/.test(text(c)));
    const empty = /(\d+\s*件の注文|注文(が|は)(ありません|見つかりません))/.test(lines(document.body));
    if (orders.length === 0 && !digital && (cards.length > 0 || !empty)) return { kind: "other" };
    return {
      kind: "list",
      orders,
      hasNext: document.querySelector("ul.a-pagination li.a-last:not(.a-disabled) a") !== null,
    };
  }
  return { kind: "other" };
})();
