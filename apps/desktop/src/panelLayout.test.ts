import { describe, expect, it } from "vitest";
import { type PanelBox, placePanel, restoreLayout } from "./panelLayout";

const box = (id: string, x: number, y: number, w: number, h: number): PanelBox => ({ id, x, y, w, h });
const at = (layout: PanelBox[]) => Object.fromEntries(layout.map((p) => [p.id, [p.x, p.y, p.w, p.h].join()]));
const base = [box("a", 0, 0, 12, 3), box("b", 0, 3, 6, 5), box("c", 6, 3, 6, 5)];

const noOverlap = (layout: PanelBox[]) =>
  layout.every((p, i) =>
    layout
      .slice(i + 1)
      .every((q) => p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y),
  );

describe("placePanel（018）", () => {
  it("横に動かすと、重なるパネルが下へよける", () => {
    expect(at(placePanel(base, box("b", 6, 3, 6, 5)))).toEqual({ a: "0,0,12,3", b: "6,3,6,5", c: "6,8,6,5" });
  });

  it("半分より下へ動かすと上下が入れ替わり、上の隙間は詰まる", () => {
    expect(at(placePanel(base, box("a", 0, 1, 12, 3)))).toEqual(at(base));
    expect(at(placePanel(base, box("a", 0, 4, 12, 3)))).toEqual({
      a: "0,5,12,3",
      b: "0,0,6,5",
      c: "6,0,6,5",
    });
  });

  it("大きくするとほかをよけ、はみ出し・小さすぎは直す", () => {
    expect(at(placePanel(base, box("b", 0, 3, 8, 6)))).toEqual({ a: "0,0,12,3", b: "0,3,8,6", c: "6,9,6,5" });
    expect(at(placePanel(base, box("c", 11, 3, 1, 1))).c).toBe("9,3,3,3");
  });

  it("どこへ動かしても重ならず、数も変わらない", () => {
    for (const id of ["a", "b", "c"])
      for (let x = -2; x < 13; x++)
        for (let y = 0; y < 14; y++)
          for (const [w, h] of [
            [3, 3],
            [7, 6],
            [12, 4],
          ] as const) {
            const next = placePanel(base, box(id, x, y, w, h));
            expect(next.length === 3 && noOverlap(next)).toBe(true);
          }
  });
});

describe("restoreLayout（018）", () => {
  it("保存した配置を使い、なくなったパネルは捨て、足りないパネルは下に足す", () => {
    const saved = JSON.stringify([box("b", 0, 0, 4, 4), box("gone", 0, 4, 4, 4), box("c", 2, 0, 6, 4)]);
    const layout = restoreLayout(saved, base);
    expect(layout.map((p) => p.id).sort()).toEqual(["a", "b", "c"]);
    expect(noOverlap(layout)).toBe(true);
    expect(at(layout).b).toBe("0,0,4,4");
  });

  it("壊れた値なら初期の配置", () => {
    for (const bad of [null, "{", "1", '[{"id":"a"}]'])
      expect(at(restoreLayout(bad, base))).toEqual(at(base));
  });
});
