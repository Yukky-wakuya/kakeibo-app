import { useEffect, useRef, useState } from "react";
import { moveItem } from "../navigation";

/** これより小さい動きはクリックとして扱う（px） */
const DRAG_THRESHOLD = 5;

/**
 * 左の一覧。ドラッグ（または Alt + ↑ / ↓）で並べ替える。
 * WebView2 では Tauri のファイルドロップが HTML5 のドラッグを横取りするため、ポインターイベントで作る。
 */
export function Sidebar<T extends string>({
  items,
  current,
  onSelect,
  onReorder,
}: {
  items: { id: T; label: string }[];
  current: T;
  onSelect: (id: T) => void;
  onReorder: (order: T[]) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  /** ドラッグ中の仮の並び。離したときに確定する */
  const [drag, setDrag] = useState<{ id: T; order: T[] } | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  /** ドラッグの直後に届くクリックで画面を切り替えないため */
  const suppressClick = useRef(false);
  useEffect(() => () => cancel.current?.(), []);

  const ids = items.map((i) => i.id);
  const labels = new Map(items.map((i) => [i.id, i.label]));

  const start = (id: T, startY: number) => {
    let order: T[] | null = null;
    const move = (e: PointerEvent) => {
      if (!order && Math.abs(e.clientY - startY) < DRAG_THRESHOLD) return;
      const others = [...(nav.current?.querySelectorAll<HTMLElement>("[data-page]") ?? [])].filter(
        (el) => el.dataset.page !== id,
      );
      const index = others.filter((el) => {
        const r = el.getBoundingClientRect();
        return e.clientY > r.top + r.height / 2;
      }).length;
      order = moveItem(ids, id, index);
      setDrag({ id, order });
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
      if (!order) return;
      suppressClick.current = true;
      setTimeout(() => {
        suppressClick.current = false;
      });
      if (order.some((x, i) => x !== ids[i])) onReorder(order);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && stop();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", key);
    cancel.current = stop;
  };

  return (
    <nav className="sidebar" ref={nav}>
      <div className="brand">
        Oiko<span>家計簿</span>
      </div>
      {(drag?.order ?? ids).map((id) => (
        <button
          key={id}
          type="button"
          className={`nav${id === current ? " active" : ""}${drag?.id === id ? " dragging" : ""}`}
          title="ドラッグ、または Alt + ↑ / ↓ で並べ替え"
          onPointerDown={(e) => {
            if (e.button === 0 && !cancel.current) start(id, e.clientY);
          }}
          onKeyDown={(e) => {
            const delta = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
            if (!e.altKey || delta === 0) return;
            e.preventDefault();
            const button = e.currentTarget;
            onReorder(moveItem(ids, id, ids.indexOf(id) + delta));
            // 並べ替えで要素が動くとフォーカスが外れるため戻す
            requestAnimationFrame(() => button.focus());
          }}
          onClick={() => {
            if (!suppressClick.current) onSelect(id);
          }}
          data-page={id}
        >
          {labels.get(id)}
        </button>
      ))}
    </nav>
  );
}
