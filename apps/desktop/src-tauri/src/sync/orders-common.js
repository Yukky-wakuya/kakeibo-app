// biome-ignore-all lint/correctness/noUnusedVariables: orders-*.js の中に埋め込んで使う
// 購入履歴の読み取り（019）の共通部分。読むだけで、ページの中身は変えず、何も押さない。
const text = (e) => (e?.textContent ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
const lines = (e) => (e?.innerText ?? "").normalize("NFKC");
/** 最初に出てくる金額。読めなければ null */
const yen = (s) => {
  const m = /([-−]?)\s*[¥\\]?\s*([-−]?)(\d[\d,]*)/.exec(s ?? "");
  return m ? Number(m[3].replaceAll(",", "")) * (m[1] || m[2] ? -1 : 1) : null;
};
const dateOf = (s) => {
  const m = /(20\d{2})\s*[年/]\s*(\d{1,2})\s*[月/]\s*(\d{1,2})/.exec(s);
  return m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : null;
};
const unique = (values) => [...new Set(values.filter(Boolean))];
const visiblePassword = () =>
  [...document.querySelectorAll("input[type=password]")].some((e) => e.getBoundingClientRect().width > 0);
/** 「商品をキャンセル」のような、これから押すボタンは含めない */
const CANCELLED = /キャンセル(済|されました|しました|完了)/;
