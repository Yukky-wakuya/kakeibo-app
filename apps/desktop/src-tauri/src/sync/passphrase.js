// 合言葉認証の欄を、直前に書かれた見出し（支店番号・口座番号・合言葉）で見分ける。
// 引数が null なら質問の一覧を返す（合言葉の画面でなければ null）。答えを渡すと、欄に入れて 1 度だけ送る。
((args) => {
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !e.disabled;
  };
  const clean = (s) => s.normalize("NFKC").replace(/\s+/g, "");
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let texts = [];
  let branch = null;
  let account = null;
  const phrases = [];
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (n.nodeType === Node.TEXT_NODE) {
      const p = n.parentElement;
      if (clean(n.data) && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName) && visible(p))
        texts.push(clean(n.data));
      continue;
    }
    if (n.tagName !== "INPUT" || !visible(n)) continue;
    if (!["text", "tel", "number", "password"].includes(n.type)) continue;
    const before = texts;
    texts = [];
    const label = before.findLast((t) => /^(支店番号|口座番号|合言葉)\d*$/.test(t)) ?? "";
    if (label.startsWith("支店番号")) branch = n;
    else if (label.startsWith("口座番号")) account = n;
    else if (label) {
      const end = before.lastIndexOf(label);
      const start = before.findLastIndex((t, i) => i < end && /^質問\d*$/.test(t));
      if (start < 0 || start + 1 >= end) return null;
      phrases.push({ input: n, question: before.slice(start + 1, end).join("") });
    }
  }
  if (phrases.length === 0) return null;
  if (!args) return phrases.map((p) => p.question);

  // 確かめてから入れるまでの間にページが変わっていたら、何も入れない
  if (location.protocol !== "https:" || location.hostname !== args.host) return false;
  if (phrases.some((p) => typeof args.answers[p.question] !== "string")) return false;
  const button = [
    ...document.querySelectorAll("button,a,input[type=submit],input[type=button],[role=button]"),
  ].find((e) => visible(e) && /^(認証(する)?|次へ)$/.test(clean(e.innerText || e.value || "")));
  if (!button) return false;
  const set = (e, v) => {
    if (!e || e.readOnly) return;
    e.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v);
    e.dispatchEvent(new Event("input", { bubbles: true }));
    e.dispatchEvent(new Event("change", { bubbles: true }));
    e.blur();
  };
  set(branch, args.branch);
  set(account, args.account);
  for (const p of phrases) set(p.input, args.answers[p.question]);
  // 入力に反応してボタンが有効になる画面のため、少し待ってから押す
  setTimeout(() => button.click(), 400);
  return true;
})(__ARGS__);
