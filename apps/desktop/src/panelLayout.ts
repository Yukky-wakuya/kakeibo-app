/** ダッシュボードのパネルの配置（純粋関数）。12 列の格子に、列 x・行 y・幅 w・高さ h で置く */
export interface PanelBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const COLUMNS = 12;
export const MIN_W = 3;
export const MIN_H = 3;
const MAX_H = 40;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const overlapX = (a: PanelBox, b: PanelBox) => a.x < b.x + b.w && b.x < a.x + a.w;
const overlap = (a: PanelBox, b: PanelBox) => overlapX(a, b) && a.y < b.y + b.h && b.y < a.y + a.h;
const byPosition = (a: PanelBox, b: PanelBox) => a.y - b.y || a.x - b.x;

/** 上の隙間を詰める。上下の順は変えない */
function compact(boxes: readonly PanelBox[]): PanelBox[] {
  const placed: PanelBox[] = [];
  for (const box of [...boxes].sort(byPosition)) {
    const above = placed.filter((p) => overlapX(p, box));
    placed.push({ ...box, y: Math.max(0, ...above.map((p) => p.y + p.h)) });
  }
  return placed;
}

/** はみ出し・小さすぎを直す */
function fit(box: PanelBox): PanelBox {
  const w = clamp(Math.round(box.w), MIN_W, COLUMNS);
  return {
    id: box.id,
    w,
    h: clamp(Math.round(box.h), MIN_H, MAX_H),
    x: clamp(Math.round(box.x), 0, COLUMNS - w),
    y: Math.max(0, Math.round(box.y)),
  };
}

/** パネルを動かす・大きさを変える。重なるパネルは下へよけ、半分より下へ動かしたら順を入れ替える */
export function placePanel(layout: readonly PanelBox[], changed: PanelBox): PanelBox[] {
  const box = fit(changed);
  const others = compact(layout.filter((p) => p.id !== box.id));
  const before = others.filter((o) => overlapX(o, box) && box.y >= o.y + o.h / 2);
  const moved = { ...box, y: Math.max(0, ...before.map((o) => o.y + o.h)) };
  const placed = [moved];
  for (const o of others) {
    let next = o;
    for (let hit = placed.find((p) => overlap(p, next)); hit; hit = placed.find((p) => overlap(p, next)))
      next = { ...next, y: hit.y + hit.h };
    placed.push(next);
  }
  return compact(placed);
}

/** 保存した配置を復元する。壊れた値・なくなったパネルは捨て、足りないパネルは下に足す */
export function restoreLayout(saved: string | null, defaults: readonly PanelBox[]): PanelBox[] {
  let list: unknown = null;
  try {
    list = JSON.parse(saved ?? "null");
  } catch {
    // 壊れた保存値は初期の配置として扱う
  }
  if (!Array.isArray(list)) return [...defaults];
  const valid = (p: unknown): p is PanelBox =>
    typeof p === "object" &&
    p !== null &&
    (["x", "y", "w", "h"] as const).every((k) => Number.isFinite((p as PanelBox)[k]));
  const known = defaults.flatMap((d) => {
    const found = list.find((p) => valid(p) && p.id === d.id);
    return found ? [fit(found)] : [];
  });
  const bottom = Math.max(0, ...known.map((p) => p.y + p.h));
  const missing = defaults
    .filter((d) => !known.some((p) => p.id === d.id))
    .map((d) => ({ ...d, y: d.y + bottom }));
  let layout: PanelBox[] = [];
  for (const p of [...known, ...missing].sort(byPosition)) layout = placeBelow(layout, p);
  return compact(layout);
}

/** 重なっていれば、空くところまで下げて足す */
function placeBelow(layout: PanelBox[], box: PanelBox): PanelBox[] {
  let next = box;
  for (let hit = layout.find((p) => overlap(p, next)); hit; hit = layout.find((p) => overlap(p, next)))
    next = { ...next, y: hit.y + hit.h };
  return [...layout, next];
}
