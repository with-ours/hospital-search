"use client";

import { type ReactNode, useRef } from "react";

export type SheetSnap = "peek" | "half" | "full";

const SNAP_ORDER: SheetSnap[] = ["peek", "half", "full"];
const NEXT_ON_TAP: Record<SheetSnap, SheetSnap> = {
  peek: "half",
  half: "full",
  full: "peek",
};
/** px/ms; a faster release flings to the next snap in that direction. */
const FLING_VELOCITY = 0.35;
const DRAG_SLOP = 6;

export const MOBILE_QUERY = "(max-width: 767.98px)";
/** Phones in landscape; matches the `side:` variant in globals.css. */
export const SIDE_PANEL_QUERY =
  "(orientation: landscape) and (max-width: 767.98px) and (max-height: 500px)";

export type PanelLayout = "sheet" | "side" | "column";

export function currentPanelLayout(): PanelLayout {
  if (!window.matchMedia(MOBILE_QUERY).matches) return "column";
  return window.matchMedia(SIDE_PANEL_QUERY).matches ? "side" : "sheet";
}

interface ResultsPanelProps {
  snap: SheetSnap;
  onSnapChange: (snap: SheetSnap) => void;
  /** Pixel height of each snap point on the current screen (phones only). */
  getSnapHeights: () => Record<SheetSnap, number>;
  /** Live height while dragging; the drag ends with onSnapChange. */
  onDragHeight: (height: number) => void;
  header: ReactNode;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

interface DragState {
  startY: number;
  startHeight: number;
  height: number;
  lastY: number;
  lastTime: number;
  velocity: number;
  moved: boolean;
}

/**
 * The result list. A column on desktop; on phones a bottom sheet over the map
 * that can be dragged (or tapped) between peek, half and full heights.
 */
export function ResultsPanel({
  snap,
  onSnapChange,
  getSnapHeights,
  onDragHeight,
  header,
  scrollRef,
  children,
}: ResultsPanelProps) {
  const panelRef = useRef<HTMLElement>(null);
  const drag = useRef<DragState | null>(null);
  const suppressClick = useRef(false);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    // Touch drags end without a click, so a flag left from the last drag
    // must not swallow this press.
    suppressClick.current = false;
    if (currentPanelLayout() !== "sheet") return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const target = event.target as HTMLElement;
    // Let buttons other than the handle and links behave normally.
    if (target.closest("a, input, button:not([data-sheet-handle])")) return;
    const height = panelRef.current?.getBoundingClientRect().height ?? 0;
    drag.current = {
      startY: event.clientY,
      startHeight: height,
      height,
      lastY: event.clientY,
      lastTime: event.timeStamp,
      velocity: 0,
      moved: false,
    };
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dy = d.startY - event.clientY;
    if (!d.moved && Math.abs(dy) < DRAG_SLOP) return;
    if (!d.moved) {
      d.moved = true;
      // Capture only once it is a drag: capturing on press would retarget a
      // plain mouse click away from the handle button.
      event.currentTarget.setPointerCapture(event.pointerId);
      panelRef.current?.setAttribute("data-dragging", "");
    }
    const { peek, full } = getSnapHeights();
    d.height = Math.min(full, Math.max(peek * 0.6, d.startHeight + dy));
    const dt = event.timeStamp - d.lastTime;
    if (dt > 0) d.velocity = (d.lastY - event.clientY) / dt;
    d.lastY = event.clientY;
    d.lastTime = event.timeStamp;
    onDragHeight(d.height);
  };

  const endDrag = () => {
    const d = drag.current;
    drag.current = null;
    panelRef.current?.removeAttribute("data-dragging");
    if (!d?.moved) return;
    suppressClick.current = true;

    const heights = getSnapHeights();
    let target: SheetSnap;
    if (Math.abs(d.velocity) > FLING_VELOCITY) {
      const up = d.velocity > 0;
      const candidates = SNAP_ORDER.filter((s) =>
        up ? heights[s] > d.height : heights[s] < d.height,
      );
      target =
        (up ? candidates[0] : candidates[candidates.length - 1]) ??
        (up ? "full" : "peek");
    } else {
      target = SNAP_ORDER.reduce((best, s) =>
        Math.abs(heights[s] - d.height) < Math.abs(heights[best] - d.height)
          ? s
          : best,
      );
    }
    onSnapChange(target);
  };

  return (
    <section
      ref={panelRef}
      aria-label="Results"
      data-snap={snap}
      className={[
        "flex flex-col bg-surface",
        // Phone: bottom sheet. Absolute (not fixed) inside the shell, so iOS
        // Safari doesn't treat it as a viewport-edge bar when tinting.
        "max-md:absolute max-md:inset-x-0 max-md:bottom-0 max-md:z-20 max-md:h-[var(--sheet-h,50dvh)] max-md:rounded-t-2xl max-md:shadow-sheet",
        "max-md:transition-[height] max-md:duration-300 max-md:ease-[cubic-bezier(0.2,0.8,0.2,1)] max-md:data-dragging:transition-none",
        // Phone in landscape: a panel down the left side.
        "side:top-[calc(env(safe-area-inset-top,0px)+4.5rem)] side:right-auto! side:h-auto! side:w-[calc(min(22rem,50vw)+env(safe-area-inset-left,0px))] side:rounded-t-none! side:rounded-tr-2xl! side:pl-[env(safe-area-inset-left,0px)] side:transition-none!",
        // Tablet: under the search bar. Desktop: between filters and map.
        "md:col-start-1 md:row-start-2 md:min-h-0 md:pl-[env(safe-area-inset-left,0px)] md:border-t md:border-r md:border-line lg:col-start-2 lg:row-start-1 lg:border-t-0",
      ].join(" ")}
    >
      <div
        className="shrink-0 select-none max-md:touch-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(event) => {
          if (suppressClick.current) {
            suppressClick.current = false;
            event.stopPropagation();
            event.preventDefault();
          }
        }}
      >
        <button
          type="button"
          data-sheet-handle
          onClick={() => onSnapChange(NEXT_ON_TAP[snap])}
          aria-label={
            snap === "full" ? "Collapse results" : "Show more results"
          }
          className="flex h-7 w-full items-end justify-center focus-visible:outline-none side:hidden md:hidden [&:focus-visible>span]:bg-primary-500"
        >
          <span className="h-1.5 w-10 rounded-full bg-line-strong" />
        </button>
        {header}
      </div>
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
      >
        {children}
      </div>
    </section>
  );
}
