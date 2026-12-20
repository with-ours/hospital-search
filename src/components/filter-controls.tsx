"use client";

import { useId } from "react";

export interface FilterState {
  distance: number;
  categories: string[];
}

export const DEFAULT_FILTERS: FilterState = { distance: 25, categories: [] };

export const distanceOptions = [1, 5, 10, 25, 50];

export const categoryOptions = [
  "Hospital",
  "Urgent Care",
  "Clinic",
  "Pharmacy",
] as const;

/** How many filters differ from the defaults, for the mobile badge. */
export function countActiveFilters(filters: FilterState): number {
  return (
    filters.categories.length +
    (filters.distance === DEFAULT_FILTERS.distance ? 0 : 1)
  );
}

interface FilterControlsProps {
  filters: FilterState;
  onFiltersChange: (filters: FilterState) => void;
}

const chip =
  "inline-flex min-h-11 items-center justify-center rounded-full border px-3.5 text-sm font-medium transition-colors select-none " +
  "border-line-strong bg-surface text-fg-muted hover:border-fg-subtle hover:text-fg " +
  "peer-checked:border-primary-600 peer-checked:bg-primary-600 peer-checked:text-white " +
  "dark:peer-checked:border-primary-400 dark:peer-checked:bg-primary-400 dark:peer-checked:text-primary-950 " +
  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary-500";

/** Distance and facility-type pickers, shared by the sidebar and the mobile sheet. */
export function FilterControls({
  filters,
  onFiltersChange,
}: FilterControlsProps) {
  // Radio groups are scoped by name across the document; the sidebar and the
  // mobile dialog can both be mounted, so each instance needs its own name.
  const id = useId();

  const toggleCategory = (category: string) => {
    const categories = filters.categories.includes(category)
      ? filters.categories.filter((c) => c !== category)
      : [...filters.categories, category];
    onFiltersChange({ ...filters, categories });
  };

  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="mb-2.5 text-xs font-semibold tracking-wide text-fg-subtle uppercase">
          Distance
        </legend>
        <div className="flex flex-wrap gap-2">
          {distanceOptions.map((miles) => (
            <label key={miles} className="relative">
              <input
                type="radio"
                name={`${id}-distance`}
                value={miles}
                checked={filters.distance === miles}
                onChange={() =>
                  onFiltersChange({ ...filters, distance: miles })
                }
                className="peer sr-only"
              />
              <span className={chip}>
                {miles} {miles === 1 ? "mile" : "mi"}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2.5 text-xs font-semibold tracking-wide text-fg-subtle uppercase">
          Facility type
        </legend>
        <div className="flex flex-wrap gap-2">
          {categoryOptions.map((category) => (
            <label key={category} className="relative">
              <input
                type="checkbox"
                checked={filters.categories.includes(category)}
                onChange={() => toggleCategory(category)}
                className="peer sr-only"
              />
              <span className={chip}>{category}</span>
            </label>
          ))}
        </div>
        <p className="mt-2 text-xs text-fg-subtle">
          {filters.categories.length === 0
            ? "Showing every type."
            : "Showing only the selected types."}
        </p>
      </fieldset>
    </div>
  );
}
