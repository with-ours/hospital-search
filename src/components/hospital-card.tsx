"use client";

import type { Hospital } from "@/lib/types";

interface HospitalCardProps {
  hospital: Hospital;
  isSelected: boolean;
  hasRoute: boolean;
  onSelect: () => void;
  onGetDirections: () => void;
  isLoadingRoute: boolean;
}

const categoryStyles: Record<string, string> = {
  Hospital:
    "bg-rose-50 text-rose-700 ring-rose-600/15 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-400/20",
  "Urgent Care":
    "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/20",
  Clinic:
    "bg-emerald-50 text-emerald-700 ring-emerald-600/15 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/20",
  Pharmacy:
    "bg-violet-50 text-violet-700 ring-violet-600/15 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-400/20",
};

const actionButton =
  "relative z-10 inline-flex h-11 items-center whitespace-nowrap justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500";

function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

export function HospitalCard({
  hospital,
  isSelected,
  hasRoute,
  onSelect,
  onGetDirections,
  isLoadingRoute,
}: HospitalCardProps) {
  const showSpecialty =
    hospital.specialty && hospital.specialty !== hospital.category;

  return (
    <article
      className={`@container relative rounded-xl border p-4 transition-[border-color,box-shadow,background-color] ${
        isSelected
          ? "border-primary-500 bg-primary-50/60 shadow-float ring-1 ring-primary-500 dark:border-primary-400 dark:bg-primary-500/10 dark:ring-primary-400"
          : "border-line bg-surface hover:border-line-strong hover:shadow-sm"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 text-base leading-snug font-semibold text-fg">
          {/* Stretched over the whole card so any tap selects it; the action
              buttons sit above it. */}
          <button
            type="button"
            onClick={onSelect}
            aria-pressed={isSelected}
            className="text-left after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-primary-500"
          >
            {hospital.Title}
          </button>
        </h3>
        {hospital.Distance !== undefined && (
          <span className="shrink-0 pt-0.5 text-sm font-semibold text-fg tabular-nums">
            {hospital.Distance.toFixed(1)} mi
          </span>
        )}
      </div>

      <p className="mt-1 text-sm text-fg-muted">{hospital.Address.Label}</p>

      {(hospital.category || showSpecialty) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {hospital.category && (
            <span
              className={`rounded-md px-2 py-0.5 font-medium ring-1 ring-inset ${
                categoryStyles[hospital.category] ??
                "bg-surface-muted text-fg-muted ring-line"
              }`}
            >
              {hospital.category}
            </span>
          )}
          {showSpecialty && (
            <span className="text-fg-subtle">{hospital.specialty}</span>
          )}
        </div>
      )}

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          disabled={isLoadingRoute}
          onClick={onGetDirections}
          aria-busy={isLoadingRoute}
          className={`${actionButton} flex-1 bg-primary-600 text-white hover:bg-primary-700 disabled:cursor-progress disabled:opacity-70 dark:bg-primary-400 dark:hover:bg-primary-300 dark:text-primary-950`}
        >
          {isLoadingRoute ? (
            <>
              <span
                className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
                aria-hidden="true"
              />
              Finding route…
            </>
          ) : (
            <>
              <svg
                className="h-4 w-4"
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
              {hasRoute ? "Showing route" : "Directions"}
            </>
          )}
        </button>
        {hospital.phoneNumber && (
          <a
            href={telHref(hospital.phoneNumber)}
            className={`${actionButton} border border-line-strong bg-surface text-fg hover:bg-surface-muted`}
            aria-label={`Call ${hospital.Title} at ${hospital.phoneNumber}`}
          >
            <svg
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"
              />
            </svg>
            {/* The number doesn't fit beside "Directions" on 320px phones. */}
            {/* Sized by the card, not the screen: the landscape side panel
                is narrow on a wide screen. */}
            <span className="tabular-nums @max-[19rem]:hidden">
              {hospital.phoneNumber}
            </span>
            <span className="@min-[19rem]:hidden">Call</span>
          </a>
        )}
      </div>
    </article>
  );
}
