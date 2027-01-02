// 明細の期間（開始日・終了日）の欄を、直前に書かれた文字で見分ける。
// 引数が null なら "empty"（空の欄がある）か "filled" を返す（期間の画面でなければ null）。期間を渡すと欄に入れる。
((args) => {
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !e.disabled;
  };
  const clean = (s) => s.normalize("NFKC").replace(/\s+/g, "");
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let label = null;
  const found = { from: null, to: null };
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (n.nodeType === Node.TEXT_NODE) {
      const m = /(開始日|終了日):?$/.exec(clean(n.data));
      if (m && visible(n.parentElement)) label = m[1] === "開始日" ? "from" : "to";
      continue;
    }
    if (n.tagName !== "INPUT" || !["text", "tel", "date"].includes(n.type) || !visible(n)) continue;
    if (label) found[label] ??= n;
    label = null;
  }
  const { from, to } = found;
  if (!from || !to) return null;
  if (!args) return from.value && to.value ? "filled" : "empty";

  if (location.protocol !== "https:" || location.hostname !== args.host) return false;
  // 画面に書かれた「○○までご指定可能」を超えない
  const limit = /(\d{4})\/(\d{2})\/(\d{2})まで(ご)?指定可能/.exec(clean(document.body.innerText));
  const last = limit ? limit.slice(1, 4).join("-") : args.to;
  const earlier = (...dates) => dates.sort()[0];
  const end = earlier(last, args.to);
  const set = (e, date) => {
    const v = e.type === "date" ? date : date.replaceAll("-", "/");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v);
    for (const type of ["input", "change", "blur"]) e.dispatchEvent(new Event(type, { bubbles: true }));
    return e.value === v;
  };
  // 利用者が入れた日付は変えない
  const a = from.value !== "" || set(from, earlier(args.from, end));
  const b = to.value !== "" || set(to, end);
  return a && b;
})(__ARGS__);
