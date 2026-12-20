"use client";

import type { RouteData } from "@/lib/types";

export function formatDuration(seconds: number): string {
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours} hr ${minutes} min` : `${hours} hr`;
  }
  return `${minutes} min`;
}

export function formatDistance(meters: number): string {
  const miles = meters / 1609.344;
  return `${miles.toFixed(1)} mi`;
}

interface RouteSummaryProps {
  hospitalName: string;
  route: RouteData;
  onClear: () => void;
}

/** Floating card over the map: drive time and distance to the routed place. */
export function RouteSummary({
  hospitalName,
  route,
  onClear,
}: RouteSummaryProps) {
  return (
    <div
      role="status"
      className={[
        "absolute left-1/2 z-10 flex w-[min(calc(100%-1.5rem),24rem)] -translate-x-1/2 items-center gap-3 rounded-2xl bg-surface py-2.5 pr-2 pl-4 shadow-float",
        // Phone: ride just above the results sheet.
        "max-md:bottom-[calc(var(--sheet-h,50dvh)+0.75rem)] max-md:transition-[bottom] max-md:duration-300 md:bottom-6",
        // Phone in landscape: centered in the map area right of the panel.
        "side:bottom-[max(0.75rem,env(safe-area-inset-bottom,0px))]! side:left-[calc((100%+min(22rem,50vw))/2)]! side:w-[min(calc(100%-min(22rem,50vw)-1.5rem),24rem)]!",
      ].join(" ")}
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-300">
        <svg
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0020 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7"
          />
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold text-fg tabular-nums">
          {formatDuration(route.durationSeconds)}
          <span className="font-normal text-fg-subtle">
            {" "}
            · {formatDistance(route.distanceMeters)} drive
          </span>
        </p>
        <p className="truncate text-xs text-fg-subtle">To {hospitalName}</p>
      </div>
      <button
        type="button"
        onClick={onClear}
        aria-label="Clear route"
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-fg-subtle hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary-500"
      >
        <svg
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path strokeLinecap="round" d="M6 18 18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}
