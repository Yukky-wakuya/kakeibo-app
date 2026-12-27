// snapshot.js が番号を付けたものだけを押す
((index) => {
  const e = document.querySelector(`[data-oiko="${index}"]`);
  if (!e) return false;
  e.click();
  return true;
})(__INDEX__);
