// 見えている欄にログイン情報を入れて 1 度だけ送る。値は Rust が資格情報ストアから直接渡す。
(({ user, password }) => {
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden" && !e.disabled;
  };
  const inputs = [...document.querySelectorAll("input")].filter(visible);
  const pass = inputs.find((e) => e.type === "password");
  const id = inputs.find(
    (e) =>
      ["text", "email", "tel"].includes(e.type) &&
      /user|login|mail|account/i.test(`${e.id} ${e.name} ${e.autocomplete}`),
  );
  const set = (e, v) => {
    e.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v);
    e.dispatchEvent(new Event("input", { bubbles: true }));
    e.dispatchEvent(new Event("change", { bubbles: true }));
  };
  if (id && !id.readOnly) set(id, user);
  if (pass) set(pass, password);
  const last = pass ?? id;
  if (!last) return false;
  // biome-ignore lint/performance/useDomNodeTextContent: 見えている文字だけを調べる
  const text = (e) =>
    (e.innerText || e.value || e.querySelector("img")?.alt || "").normalize("NFKC").replace(/\s+/g, "");
  const submit = () => {
    const buttons = [
      ...document.querySelectorAll("a,button,input[type=submit],input[type=button],[role=button]"),
    ].filter(visible);
    const b = buttons.find((e) => /^(ログイン(する)?|次へ|サインイン|Next|Log ?in|Sign ?in)$/i.test(text(e)));
    if (b) b.click();
    else last.form?.requestSubmit();
  };
  // 入力に反応してボタンが有効になる画面のため、少し待ってから押す
  setTimeout(submit, 400);
  return true;
})(__CREDENTIALS__);
