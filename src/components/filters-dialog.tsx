"use client";

import { useEffect, useRef } from "react";
import {
  DEFAULT_FILTERS,
  FilterControls,
  type FilterState,
} from "./filter-controls";

interface FiltersDialogProps {
  open: boolean;
  onClose: () => void;
  filters: FilterState;
  onFiltersChange: (filters: FilterState) => void;
  resultCount: number;
}

/**
 * Filter sheet for phones and tablets (desktop has the sidebar). A native modal <dialog> gives focus trapping,
 * Escape to close and an inert background in every current browser.
 */
export function FiltersDialog({
  open,
  onClose,
  filters,
  onFiltersChange,
  resultCount,
}: FiltersDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Close if the layout switches to desktop while open (rotation, resize).
  useEffect(() => {
    if (!open) return;
    const query = window.matchMedia("(min-width: 1024px)");
    const onChange = () => query.matches && onClose();
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [open, onClose]);

  const isDefault =
    filters.distance === DEFAULT_FILTERS.distance &&
    filters.categories.length === 0;

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: backdrop click only; Escape closes natively via onCancel.
    <dialog
      ref={ref}
      aria-labelledby="filters-dialog-title"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // A click on the backdrop lands on the <dialog> itself.
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="filters-dialog m-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-hidden rounded-t-2xl bg-surface p-0 text-fg shadow-sheet md:m-auto md:max-w-md md:rounded-2xl lg:hidden"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 id="filters-dialog-title" className="text-lg font-semibold">
            Filters
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close filters"
            className="-mr-2 grid h-11 w-11 place-items-center rounded-full text-fg-subtle hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary-500"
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
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">
          <FilterControls filters={filters} onFiltersChange={onFiltersChange} />
        </div>
        <div className="flex gap-3 border-t border-line px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={isDefault}
            onClick={() => onFiltersChange(DEFAULT_FILTERS)}
            className="h-12 rounded-xl px-4 text-sm font-semibold text-fg-muted hover:bg-surface-muted disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-primary-500"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-12 flex-1 rounded-xl bg-primary-600 text-sm font-semibold text-white hover:bg-primary-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 dark:bg-primary-400 dark:text-primary-950 dark:hover:bg-primary-300"
          >
            Show {resultCount} {resultCount === 1 ? "place" : "places"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
