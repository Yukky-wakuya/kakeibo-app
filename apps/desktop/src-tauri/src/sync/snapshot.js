// ページから操作に必要な情報だけを読む。押してよいのは、ここで番号を付けた 3 種類だけ（click.js が確かめる）。
(() => {
  // ページの切り替え中は本文がまだない
  if (location.protocol !== "https:" || !document.body) return null;
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  };
  const text = (e) =>
    (e.innerText || e.value || e.getAttribute("aria-label") || e.querySelector("img")?.alt || "")
      .normalize("NFKC")
      .replace(/\s+/g, "");
  const inputs = [...document.querySelectorAll("input")].filter((e) => visible(e) && !e.disabled);
  const password = inputs.some((e) => e.type === "password");
  const texts = inputs.filter((e) => ["text", "email", "tel", "number"].includes(e.type));
  const body = (document.body?.innerText ?? "").normalize("NFKC");
  const asks =
    /ワンタイム(キー|パスワード)|合言葉|認証(コード|番号|キー)|確認コード|第2パスワード|画像認証|ロボットではありません/;
  const isUser = (e) => /user|login|mail|account/i.test(`${e.id} ${e.name} ${e.autocomplete}`);
  const user = texts.some(isUser);
  const challenge =
    asks.test(body) && (texts.some((e) => !isUser(e)) || (password && !user && /第2パスワード/.test(body)));

  const questions = __PASSPHRASE__;
  const period = __PERIOD__;

  for (const e of document.querySelectorAll("[data-oiko]")) delete e.dataset.oiko;
  const rules = {
    csvLink: /^(明細コピー用)?(Excel)?[(]?CSV[)]?(形式)?(で|を)?(ダウンロード|保存)?(する)?$/i,
    statementLink: /^(入出金明細|ご利用明細)(を見る|照会)?$/,
    loginLink: /^(楽天会員)?(楽天e-NAVI)?(に|へ)?ログイン(する)?$/i,
  };
  const found = { csvLink: null, statementLink: null, loginLink: null };
  const all = [...document.querySelectorAll("a,button,input[type=submit],input[type=button],[role=button]")];
  all.forEach((e, i) => {
    if (!visible(e)) return;
    const t = text(e);
    for (const [name, re] of Object.entries(rules)) {
      if (found[name] !== null || !re.test(t)) continue;
      found[name] = i;
      e.dataset.oiko = String(i);
    }
  });
  return {
    url: location.href,
    ready: document.readyState === "complete",
    // 日付の欄を、ログインや追加の認証の欄と取り違えない
    user: user && period === null,
    password,
    challenge: challenge && period === null,
    passphrase: questions !== null,
    periodEmpty: period === "empty",
    ...found,
  };
})();
