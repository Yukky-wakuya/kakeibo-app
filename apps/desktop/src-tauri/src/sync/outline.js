// 読めなかったページの骨組み。見出しに使う決まった言葉のほかは、文字と数字をすべて伏せる（利用者の PC 内にだけ保存する）。
(() => {
  if (!document.body) return "";
  const KNOWN =
    /注文日|注文番号|注文詳細|注文合計|購入履歴|合計|小計|単価|数量|個数|送料|配送料|手数料|クーポン|ポイント|請求額|請求金額|支払い金額|支払金額|割引|キャンセル|ログイン|次へ|[¥:：円年月日]/g;
  const mask = (s) => {
    let out = "";
    let last = 0;
    const hide = (t) =>
      t
        .replace(/\d/g, "0")
        .replace(/[^\s0]/gu, "＊")
        .replace(/＊{9,}/g, "＊＊＊＊＊＊＊＊");
    for (const m of s.matchAll(KNOWN)) {
      out += hide(s.slice(last, m.index)) + m[0];
      last = m.index + m[0].length;
    }
    return (out + hide(s.slice(last))).replace(/\s+/g, " ").trim();
  };
  const out = [`${location.hostname}${location.pathname.replace(/\d/g, "0")}`];
  let size = 0;
  const walk = (e, depth) => {
    if (size > 300_000 || /^(SCRIPT|STYLE|SVG|NOSCRIPT|LINK|META|IFRAME)$/i.test(e.tagName)) return;
    const attributes = ["class", "data-component", "data-testid", "type", "role"]
      .map((n) => [n, e.getAttribute(n)])
      .filter(([, v]) => v)
      .map(([n, v]) => ` ${n}="${v.replace(/\d{3,}/g, "000").slice(0, 120)}"`);
    const label = e.getAttribute("aria-label");
    if (label) attributes.push(` aria-label="${mask(label)}"`);
    const own = mask(
      [...e.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.data)
        .join(" "),
    );
    const line = `${" ".repeat(Math.min(depth, 40))}${e.tagName.toLowerCase()}${attributes.join("")}${own ? ` | ${own}` : ""}`;
    size += line.length;
    out.push(line);
    for (const c of e.children) walk(c, depth + 1);
  };
  walk(document.body, 0);
  return out.join("\n");
})();
