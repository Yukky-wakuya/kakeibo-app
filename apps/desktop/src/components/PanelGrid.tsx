import { type ReactNode, useEffect, useRef, useState } from "react";
import { COLUMNS, type PanelBox, placePanel } from "../panelLayout";

const ROW = 32;
const GAP = 12;
/** これより狭い窓では 1 列に並べ、動かせなくする（px） */
const NARROW = 720;

export interface PanelSize {
  width: number;
  height: number;
}

export interface PanelDefinition {
  id: string;
  title: string;
  /** 見出しの右に置くもの */
  actions?: ReactNode;
  /** 中身。大きさに合わせて出す量を変える */
  render: (size: PanelSize) => ReactNode;
}

/** 要素の中身の大きさ。変わるたびに更新する */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState<PanelSize>({ width: 0, height: 0 });
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

function PanelBody({ render }: Pick<PanelDefinition, "render">) {
  const [ref, size] = useSize<HTMLDivElement>();
  return (
    <div className="panel-body" ref={ref}>
      {size.width > 0 && render(size)}
    </div>
  );
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * 見出しのドラッグで動かし、右下のつまみで大きさを変えられるパネルの並び。つまみにフォーカスすれば矢印キーでもできる。
 * HTML5 のドラッグは WebView2 では Tauri に横取りされるため、ポインターイベントで作る
 */
export function PanelGrid({
  panels,
  layout,
  onChange,
}: {
  panels: PanelDefinition[];
  layout: PanelBox[];
  onChange: (layout: PanelBox[]) => void;
}) {
  const [grid, { width }] = useSize<HTMLDivElement>();
  /** 操作中の仮の配置。離したときに確定する */
  const [drag, setDrag] = useState<{ id: string; layout: PanelBox[] } | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);
  const narrow = width > 0 && width < NARROW;

  const start = (box: PanelBox, mode: "move" | "resize", e: React.PointerEvent) => {
    const el = grid.current;
    if (!el || narrow || e.button !== 0 || cancel.current) return;
    e.preventDefault();
    const cell = (width + GAP) / COLUMNS;
    // 途中で画面がスクロールしてもずれないよう、格子からの位置で測る
    const position = (ev: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      return [ev.clientX - r.left, ev.clientY - r.top] as const;
    };
    const [x0, y0] = position(e);
    let next: PanelBox[] | null = null;
    const move = (ev: PointerEvent) => {
      const scroller = el.closest(".content");
      if (ev.clientY > window.innerHeight - 32) scroller?.scrollBy(0, 16);
      else if (ev.clientY < 32) scroller?.scrollBy(0, -16);
      const [x, y] = position(ev);
      const dx = Math.round((x - x0) / cell);
      const dy = Math.round((y - y0) / (ROW + GAP));
      if (!next && dx === 0 && dy === 0) return;
      next = placePanel(
        layout,
        mode === "move"
          ? { ...box, x: box.x + dx, y: box.y + dy }
          : { ...box, w: Math.min(box.w + dx, COLUMNS - box.x), h: box.h + dy },
      );
      setDrag({ id: box.id, layout: next });
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", key);
      cancel.current = null;
      setDrag(null);
    };
    const drop = () => {
      stop();
      if (next) onChange(next);
    };
    const key = (ev: KeyboardEvent) => ev.key === "Escape" && stop();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", key);
    cancel.current = stop;
  };

  const onKey = (box: PanelBox, mode: "move" | "resize") => (e: React.KeyboardEvent) => {
    const d = ARROWS[e.key];
    if (!d || narrow) return;
    e.preventDefault();
    const [dx, dy] = d;
    // 上下の移動は、隣のパネルの半分を越える分だけ動かさないと入れ替わらない
    const neighbor = layout
      .filter((p) => p.x < box.x + box.w && box.x < p.x + p.w)
      .find((p) => (dy > 0 ? p.y === box.y + box.h : p.y + p.h === box.y));
    const step = mode === "move" && neighbor ? neighbor.h : 1;
    onChange(
      placePanel(
        layout,
        mode === "move"
          ? { ...box, x: box.x + dx, y: box.y + dy * step }
          : { ...box, w: Math.min(box.w + dx, COLUMNS - box.x), h: box.h + dy },
      ),
    );
  };

  const boxes = drag?.layout ?? layout;
  // 画面の読み上げ・キーボードの順を見た目にそろえつつ、ドラッグ中に要素を並べ替えない
  const order = [...layout].sort((a, b) => a.y - b.y || a.x - b.x);
  return (
    <div className={`panel-grid${drag ? " dragging" : ""}`} ref={grid}>
      {order.map(({ id }) => {
        const panel = panels.find((p) => p.id === id);
        const box = boxes.find((p) => p.id === id);
        if (!panel || !box) return null;
        return (
          <article
            key={id}
            className={`card panel${drag?.id === id ? " active" : ""}`}
            style={{
              gridColumn: narrow ? "1 / -1" : `${box.x + 1} / span ${box.w}`,
              gridRow: narrow ? `span ${box.h}` : `${box.y + 1} / span ${box.h}`,
            }}
            data-panel={id}
          >
            <header
              className="panel-head"
              onPointerDown={(e) => {
                const control = (e.target as Element).closest("button, select, input");
                if (!control || control.classList.contains("panel-grip")) start(box, "move", e);
              }}
            >
              {!narrow && (
                <button
                  type="button"
                  className="panel-grip"
                  aria-label={`「${panel.title}」を動かす`}
                  title="ドラッグ、または矢印キーで動かす"
                  onKeyDown={onKey(box, "move")}
                >
                  ⠿
                </button>
              )}
              <h2 className="grow">{panel.title}</h2>
              {panel.actions}
            </header>
            <PanelBody render={panel.render} />
            {!narrow && (
              <button
                type="button"
                className="panel-resize"
                aria-label={`「${panel.title}」の大きさを変える`}
                title="ドラッグ、または矢印キーで大きさを変える"
                onPointerDown={(e) => start(box, "resize", e)}
                onKeyDown={onKey(box, "resize")}
              />
            )}
          </article>
        );
      })}
    </div>
  );
}
