"use client";

import { useEffect, useId, useRef, useState } from "react";
import { callAutocomplete, callGetPlace } from "@/lib/location-api-client";
import type { Place, Position } from "@/lib/types";

export interface UserLocation {
  position: Position;
  label: string;
}

interface LocationSearchProps {
  location: UserLocation;
  onLocationChange: (location: UserLocation) => void;
  /** Extra classes for the input field's box. */
  fieldClassName?: string;
}

const MIN_QUERY_LENGTH = 3;

/**
 * Autocomplete titles for streets and addresses read "United States, NY, New
 * York, ...", so every option looks alike. Lead with the name for places and
 * with the first part of the address otherwise.
 */
function describePlace(place: Place): { primary: string; secondary: string } {
  const label = place.Address.Label.replace(/, United States$/, "");
  if (place.PlaceType === "PointOfInterest" && place.Title) {
    return { primary: place.Title, secondary: label };
  }
  const [first, ...rest] = label.split(", ");
  return { primary: first ?? label, secondary: rest.join(", ") };
}

function isPosition(value: unknown): value is Position {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => typeof n === "number" && Number.isFinite(n))
  );
}

/**
 * Address autocomplete (ARIA combobox) with a "use my location" button.
 * Autocomplete results carry no coordinates, so choosing one looks the place
 * up before reporting the new location.
 */
export function LocationSearch({
  location,
  onLocationChange,
  fieldClassName = "",
}: LocationSearchProps) {
  const listboxId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState(location.label);
  const [syncedLabel, setSyncedLabel] = useState(location.label);
  // Suggestions remember the query they answer, so a stale list is never
  // shown or picked with Enter while a newer request is in flight.
  const [results, setResults] = useState<{ query: string; items: Place[] }>({
    query: "",
    items: [],
  });
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<"resolving" | "locating" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Each pick or "use my location" gets an id; only the latest may land.
  const requestRef = useRef(0);
  // Set on focus so the click that focused the field can't undo select().
  const selectOnReleaseRef = useRef(false);
  // True while we blur the input ourselves after a pick, so onBlur doesn't
  // put the old label back.
  const committingRef = useRef(false);
  const listboxRef = useRef<HTMLDivElement>(null);

  // Show the new label when the location changes from outside (or after a
  // pick), without an effect.
  if (syncedLabel !== location.label) {
    setSyncedLabel(location.label);
    setQuery(location.label);
  }

  const editing = query !== location.label;
  const trimmed = query.trim();
  const suggestions = results.query === trimmed ? results.items : [];

  useEffect(() => {
    if (!editing || trimmed.length < MIN_QUERY_LENGTH) {
      setResults({ query: "", items: [] });
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const response = await callAutocomplete(
          {
            QueryText: trimmed,
            MaxResults: 5,
            BiasPosition: location.position,
            Filter: { IncludeCountries: ["USA"] },
          },
          controller.signal,
        );
        if (!response.ok) throw new Error(`Autocomplete ${response.status}`);
        const data = (await response.json()) as { ResultItems?: Place[] };
        setResults({ query: trimmed, items: data.ResultItems ?? [] });
        setActiveIndex(-1);
        setMessage(null);
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Location autocomplete error:", error);
        setResults({ query: trimmed, items: [] });
        setMessage("Address search is unavailable right now.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [editing, trimmed, location.position]);

  // Close (and put the current location back) on a tap or click outside.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
      setQuery((q) => (busy ? q : location.label));
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [location.label, busy]);

  const showList = open && editing && suggestions.length > 0;

  const choose = async (place: Place, viaKeyboard = false) => {
    const request = ++requestRef.current;
    setOpen(false);
    setBusy("resolving");
    setMessage(null);
    try {
      let position: Position | null = isPosition(place.Position)
        ? place.Position
        : null;
      if (!position) {
        const response = await callGetPlace(place.PlaceId);
        if (!response.ok) throw new Error(`Get place ${response.status}`);
        const details = (await response.json()) as { Position?: unknown };
        if (!isPosition(details.Position)) throw new Error("No position");
        position = details.Position;
      }
      if (request !== requestRef.current) return;
      setQuery(place.Address.Label);
      onLocationChange({ position, label: place.Address.Label });
      // Keep keyboard users where they are; on touch, drop the keyboard.
      if (!viaKeyboard) {
        committingRef.current = true;
        inputRef.current?.blur();
        committingRef.current = false;
      }
    } catch (error) {
      if (request !== requestRef.current) return;
      console.error("Failed to look up place:", error);
      setMessage("Couldn't load that address. Try another one.");
    } finally {
      if (request === requestRef.current) setBusy(null);
    }
  };

  const locateMe = () => {
    if (!("geolocation" in navigator)) {
      setMessage("This browser can't share your location.");
      return;
    }
    const request = ++requestRef.current;
    setBusy("locating");
    setMessage(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request !== requestRef.current) return;
        setBusy(null);
        setOpen(false);
        setQuery("Current location");
        onLocationChange({
          position: [coords.longitude, coords.latitude],
          label: "Current location",
        });
      },
      (error) => {
        if (request !== requestRef.current) return;
        setBusy(null);
        setMessage(
          error.code === error.PERMISSION_DENIED
            ? "Location access is off. Allow it in your browser settings, or type an address."
            : "Couldn't find your location. Type an address instead.",
        );
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (suggestions.length === 0) return;
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex(
        (i) => (i + step + suggestions.length) % suggestions.length,
      );
    } else if (event.key === "Enter") {
      const place = suggestions[activeIndex] ?? suggestions[0];
      if (editing && place) {
        event.preventDefault();
        void choose(place, true);
      }
    } else if (event.key === "Escape") {
      if (showList) {
        setOpen(false);
      } else {
        setQuery(location.label);
        setMessage(null);
      }
    }
  };

  const spinner = loading || busy !== null;

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <div
        className={`flex h-12 items-center rounded-xl border border-line-strong bg-surface transition-shadow focus-within:border-primary-500 focus-within:ring-2 focus-within:ring-primary-500/30 ${fieldClassName}`}
      >
        <svg
          className="ml-3 h-5 w-5 shrink-0 text-fg-subtle"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M17.657 16.657 13.414 20.9a2 2 0 0 1-2.827 0l-4.244-4.243a8 8 0 1 1 11.314 0z"
          />
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M15 11a3 3 0 1 1-6 0 3 3 0 0 1 6 0z"
          />
        </svg>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Your location"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listboxId}
          aria-activedescendant={
            showList && activeIndex >= 0
              ? `${listboxId}-${activeIndex}`
              : undefined
          }
          value={query}
          placeholder="Enter an address"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          onChange={(e) => {
            // Typing again cancels a pick or locate that is still pending.
            if (busy) {
              requestRef.current += 1;
              setBusy(null);
            }
            setQuery(e.target.value);
            setOpen(true);
            setMessage(null);
          }}
          onFocus={(e) => {
            setOpen(true);
            // Select the whole address so typing replaces it. A click or tap
            // places the caret after focus, so select again on release.
            e.currentTarget.select();
            selectOnReleaseRef.current = true;
          }}
          // Touch WebKit places the caret after click, so select on the
          // next task.
          onClick={(e) => {
            if (!selectOnReleaseRef.current) return;
            selectOnReleaseRef.current = false;
            const input = e.currentTarget;
            setTimeout(() => {
              if (document.activeElement === input) input.select();
            }, 0);
          }}
          onBlur={(e) => {
            selectOnReleaseRef.current = false;
            // Firefox leaves a long value scrolled to where the caret was.
            const input = e.currentTarget;
            requestAnimationFrame(() => {
              input.scrollLeft = 0;
            });
            // Leaving the field (Tab, or "Done" on a phone keyboard) closes
            // the list and shows the real location again, like an outside
            // click. Moving into the list doesn't count.
            const next = e.relatedTarget as Node | null;
            if (next && listboxRef.current?.contains(next)) return;
            if (committingRef.current || busy) return;
            setOpen(false);
            setQuery(location.label);
          }}
          onKeyDown={onKeyDown}
          // 16px: smaller text makes iOS zoom in on focus (phones, iPads, and
          // phones in landscape that get the tablet layout).
          className="h-full min-w-0 flex-1 truncate bg-transparent px-2.5 text-base text-fg outline-none placeholder:text-fg-subtle"
        />
        {spinner && (
          <span
            className="mr-1 h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-primary-500 border-t-transparent"
            role="status"
            aria-label={busy === "locating" ? "Finding you" : "Searching"}
          />
        )}
        <button
          type="button"
          onClick={locateMe}
          disabled={busy !== null}
          aria-label="Use my current location"
          title="Use my current location"
          className="mr-0.5 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-fg-subtle transition-colors hover:bg-surface-muted hover:text-primary-600 focus-visible:outline-2 focus-visible:outline-primary-500 disabled:opacity-50 dark:hover:text-primary-400"
        >
          <svg
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="3.5" />
            <path strokeLinecap="round" d="M12 2v3m0 14v3M2 12h3m14 0h3" />
            <circle cx="12" cy="12" r="7.5" />
          </svg>
        </button>
      </div>

      <div
        ref={listboxRef}
        id={listboxId}
        role="listbox"
        aria-label="Address suggestions"
        hidden={!showList}
        className="absolute inset-x-0 top-full z-50 mt-1.5 max-h-[min(20rem,50dvh)] overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface py-1 shadow-float"
      >
        {suggestions.map((place, index) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the combobox input handles arrow keys and Enter (aria-activedescendant).
          <div
            key={place.PlaceId}
            id={`${listboxId}-${index}`}
            role="option"
            tabIndex={-1}
            aria-selected={index === activeIndex}
            // Keep focus in the input on desktop. Not onPointerDown: on touch
            // WebKit, cancelling pointerdown also cancels the tap's click.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void choose(place)}
            onPointerEnter={() => setActiveIndex(index)}
            className="cursor-pointer px-3.5 py-2.5 aria-selected:bg-surface-muted"
          >
            <div className="truncate text-sm font-medium text-fg">
              {describePlace(place).primary}
            </div>
            <div className="truncate text-xs text-fg-subtle">
              {describePlace(place).secondary}
            </div>
          </div>
        ))}
      </div>

      {message && (
        <p
          role="alert"
          className="absolute inset-x-0 top-full z-40 mt-1.5 rounded-lg bg-surface px-3 py-2 text-xs text-red-700 shadow-float dark:text-red-300"
        >
          {message}
        </p>
      )}
    </div>
  );
}
