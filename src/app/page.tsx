"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  countActiveFilters,
  DEFAULT_FILTERS,
  FilterControls,
  type FilterState,
} from "@/components/filter-controls";
import { FiltersDialog } from "@/components/filters-dialog";
import {
  LocationSearch,
  type UserLocation,
} from "@/components/location-search";
import { MapContainer, type MapPadding } from "@/components/map-container";
import { ResultCards } from "@/components/result-cards";
import {
  currentPanelLayout,
  MOBILE_QUERY,
  type PanelLayout,
  ResultsPanel,
  type SheetSnap,
  SIDE_PANEL_QUERY,
} from "@/components/results-panel";
import { RouteSummary } from "@/components/route-summary";
import { useHospitalSearch } from "@/hooks/use-hospital-search";
import { callCalculateRoutes } from "@/lib/location-api-client";
import type { Hospital, Position, RouteData } from "@/lib/types";
import { validateAllAddresses } from "@/lib/validate-addresses";

const DEFAULT_LOCATION: UserLocation = {
  position: [-73.9857, 40.7484],
  label: "350 5th Ave, New York, NY 10118",
};

/** Height of the floating search bar on phones, below the safe area. */
const TOP_BAR_HEIGHT = 72;
const PEEK_HEIGHT = 136;

interface Viewport {
  width: number;
  height: number;
  layout: PanelLayout;
  safeTop: number;
  safeBottom: number;
  safeLeft: number;
}

function readSafeAreaInsets(): { top: number; bottom: number; left: number } {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;visibility:hidden;pointer-events:none;" +
    "padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);" +
    "padding-left:env(safe-area-inset-left,0px)";
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const insets = {
    top: Number.parseFloat(style.paddingTop) || 0,
    bottom: Number.parseFloat(style.paddingBottom) || 0,
    left: Number.parseFloat(style.paddingLeft) || 0,
  };
  probe.remove();
  return insets;
}

function measureViewport(): Viewport {
  const { top, bottom, left } = readSafeAreaInsets();
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    layout: currentPanelLayout(),
    safeTop: top,
    safeBottom: bottom,
    safeLeft: left,
  };
}

function snapHeights(viewport: Viewport): Record<SheetSnap, number> {
  const topBarBottom = viewport.safeTop + TOP_BAR_HEIGHT;
  const full = Math.max(240, viewport.height - topBarBottom - 8);
  const peek = Math.min(full, PEEK_HEIGHT + viewport.safeBottom);
  const half = Math.min(
    full,
    Math.max(peek + 120, Math.round(viewport.height * 0.48)),
  );
  return { peek, half, full };
}

function isRouteLine(value: unknown): value is Position[] {
  return (
    Array.isArray(value) &&
    value.length > 1 &&
    value.every(
      (p) =>
        Array.isArray(p) &&
        p.length >= 2 &&
        Number.isFinite(p[0]) &&
        Number.isFinite(p[1]),
    )
  );
}

export default function HomePage() {
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [location, setLocation] = useState<UserLocation>(DEFAULT_LOCATION);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const [scrollRequest, setScrollRequest] = useState(0);
  const [route, setRoute] = useState<{
    hospital: Hospital;
    data: RouteData;
  } | null>(null);
  const [routeLoadingId, setRouteLoadingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [snap, setSnap] = useState<SheetSnap>("half");
  const [viewport, setViewport] = useState<Viewport | null>(null);

  const shellRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const mapRegionRef = useRef<HTMLElement>(null);
  const routeRequest = useRef<AbortController | null>(null);
  // Read by getPadding when the map animates; set in the same handlers that
  // change the state, so a camera move started in the same update sees them.
  const snapRef = useRef(snap);
  const viewportRef = useRef(viewport);
  const routeShownRef = useRef(false);

  const hospitals = useHospitalSearch(filters, location.position);

  // Selection and route end when their hospital leaves the results, so they
  // don't reappear later when a filter is undone.
  const inResults = (id: string) => hospitals.some((h) => h.PlaceId === id);
  if (selectedId && !inResults(selectedId)) setSelectedId(null);
  if (route && !inResults(route.hospital.PlaceId)) setRoute(null);
  const selectedHospitalId =
    selectedId && inResults(selectedId) ? selectedId : null;
  const visibleRoute =
    route && inResults(route.hospital.PlaceId) ? route : null;
  routeShownRef.current = visibleRoute !== null;

  useEffect(() => {
    const queries = [MOBILE_QUERY, SIDE_PANEL_QUERY].map((q) =>
      window.matchMedia(q),
    );
    const update = () => {
      const next = measureViewport();
      viewportRef.current = next;
      setViewport(next);
    };
    update();
    window.addEventListener("resize", update);
    for (const q of queries) q.addEventListener("change", update);
    return () => {
      window.removeEventListener("resize", update);
      for (const q of queries) q.removeEventListener("change", update);
    };
  }, []);

  const sheetHeight =
    viewport?.layout === "sheet" ? snapHeights(viewport)[snap] : null;

  // The map asks for padding while it is created, which is before this
  // component's own effects run, so measure on first use.
  const currentViewport = useCallback(() => {
    viewportRef.current ??= measureViewport();
    return viewportRef.current;
  }, []);

  const applySnap = useCallback(
    (next: SheetSnap) => {
      snapRef.current = next;
      const vp = currentViewport();
      if (vp?.layout === "sheet" && shellRef.current) {
        // Set the height now: React won't touch the style if the snap is
        // unchanged after a drag, and the map may read it this frame.
        shellRef.current.style.setProperty(
          "--sheet-h",
          `${snapHeights(vp)[next]}px`,
        );
      }
      setSnap(next);
    },
    [currentViewport],
  );

  const handleDragHeight = useCallback((height: number) => {
    shellRef.current?.style.setProperty("--sheet-h", `${height}px`);
  }, []);

  const getSnapHeights = useCallback(
    () => snapHeights(currentViewport()),
    [currentViewport],
  );

  const getPadding = useCallback((): MapPadding => {
    const vp = currentViewport();
    if (vp.layout === "side") {
      const panel = Math.min(352, vp.width / 2) + vp.safeLeft;
      return {
        top: vp.safeTop + 16,
        bottom: routeShownRef.current ? 88 : 16,
        left: panel + 16,
        right: 24,
      };
    }
    if (vp.layout !== "sheet") {
      return { top: 56, bottom: 56, left: 56, right: 56 };
    }
    const sheet = snapHeights(vp)[snapRef.current];
    return {
      top: vp.safeTop + TOP_BAR_HEIGHT + 16,
      // Leave room for the route summary that floats above the sheet.
      bottom: sheet + (routeShownRef.current ? 84 : 20),
      left: 28,
      right: 28,
    };
  }, [currentViewport]);

  const handleCardSelect = (hospital: Hospital) => {
    setSelectedId(hospital.PlaceId);
    if (viewportRef.current?.layout === "sheet" && snapRef.current === "full")
      applySnap("half");
    setFocusRequest((n) => n + 1);
  };

  const handleMarkerClick = (hospital: Hospital) => {
    setSelectedId(hospital.PlaceId);
    if (viewportRef.current?.layout === "sheet" && snapRef.current === "peek")
      applySnap("half");
    setScrollRequest((n) => n + 1);
    // The sheet may now cover the marker.
    setFocusRequest((n) => n + 1);
  };

  const handleLocationChange = useCallback((next: UserLocation) => {
    routeRequest.current?.abort();
    setRouteLoadingId(null);
    setRoute(null);
    setSelectedId(null);
    setNotice(null);
    setLocation(next);
  }, []);

  const handleGetDirections = useCallback(
    async (hospital: Hospital) => {
      routeRequest.current?.abort();
      const controller = new AbortController();
      routeRequest.current = controller;
      setRouteLoadingId(hospital.PlaceId);
      setNotice(null);

      try {
        const response = await callCalculateRoutes(
          { Origin: location.position, Destination: hospital.Position },
          controller.signal,
        );
        if (!response.ok) throw new Error(`Routes API ${response.status}`);
        const data = await response.json();
        const summary = data.Routes?.[0];
        const coordinates = (summary?.Legs ?? []).flatMap(
          (leg: { Geometry?: { LineString?: Position[] } }) =>
            leg.Geometry?.LineString ?? [],
        );
        if (!summary || !isRouteLine(coordinates)) {
          throw new Error("No drivable route");
        }

        if (viewportRef.current?.layout === "sheet") applySnap("peek");
        routeShownRef.current = true;
        setSelectedId(hospital.PlaceId);
        setRoute({
          hospital,
          data: {
            coordinates,
            distanceMeters: summary.Summary?.Distance ?? 0,
            durationSeconds: summary.Summary?.Duration ?? 0,
          },
        });
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Failed to calculate route:", error);
        setNotice(`Couldn't get directions to ${hospital.Title}. Try again.`);
      } finally {
        if (routeRequest.current === controller) {
          routeRequest.current = null;
          setRouteLoadingId(null);
        }
      }
    },
    [location.position, applySnap],
  );

  const closeFilters = useCallback(() => setFiltersOpen(false), []);

  const handleClearRoute = useCallback(() => {
    routeShownRef.current = false;
    setRoute(null);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => () => routeRequest.current?.abort(), []);

  // Start the list at the top whenever the result set changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: hospitals is the trigger.
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [hospitals]);

  // Expose validation function to console for manual testing
  useEffect(() => {
    if (process.env.NODE_ENV === "development") {
      (
        window as unknown as { validateAddresses?: () => Promise<void> }
      ).validateAddresses = () => {
        console.log("Starting address validation...");
        return validateAllAddresses();
      };
      console.log(
        "Tip: Run validateAddresses() in the console to validate all hospital addresses",
      );
    }
  }, []);

  const activeFilterCount = countActiveFilters(filters);
  const missingApiKey = !process.env.NEXT_PUBLIC_LOCATION_SERVICES_API_KEY;
  const resultLabel = `${hospitals.length} ${hospitals.length === 1 ? "place" : "places"}`;

  return (
    <div
      ref={shellRef}
      className="app-shell relative overflow-hidden bg-canvas max-md:[--map-inset-top:calc(env(safe-area-inset-top,0px)+4.5rem)] side:[--map-inset-top:0px]! md:grid md:grid-cols-[22rem_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)] lg:grid-cols-[18rem_24rem_minmax(0,1fr)] lg:grid-rows-1 xl:grid-cols-[20rem_26rem_minmax(0,1fr)]"
      style={
        sheetHeight === null
          ? undefined
          : ({ "--sheet-h": `${sheetHeight}px` } as React.CSSProperties)
      }
    >
      {/* Desktop: filters sidebar. Phone: the floating search bar. */}
      <aside
        aria-label="Search and filters"
        className={[
          "z-30 flex flex-col",
          "max-md:pointer-events-none max-md:absolute max-md:inset-x-0 max-md:top-0 max-md:px-3 max-md:pt-[calc(env(safe-area-inset-top,0px)+0.75rem)]",
          "side:right-auto! side:w-[calc(min(22rem,50vw)+env(safe-area-inset-left,0px))] side:pl-[calc(env(safe-area-inset-left,0px)+0.75rem)]!",
          // Tablet: top of the left column. Desktop: full-height sidebar.
          "md:col-start-1 md:row-start-1 md:border-r md:border-line md:bg-surface md:pt-[env(safe-area-inset-top,0px)] md:pb-4 md:pl-[env(safe-area-inset-left,0px)] lg:pb-0",
        ].join(" ")}
      >
        <div className="hidden items-center gap-2.5 px-5 pt-5 pb-4 md:flex [@media(max-height:520px)]:hidden">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-rose-600 text-white">
            <svg
              className="h-5 w-5"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z" />
            </svg>
          </span>
          <h1 className="text-lg font-semibold tracking-tight text-fg">
            Hospital Search
          </h1>
        </div>

        <div className="flex gap-2 max-md:pointer-events-auto md:px-5">
          <h1 className="sr-only md:hidden [@media(max-height:520px)]:block">
            Hospital Search
          </h1>
          <LocationSearch
            location={location}
            onLocationChange={handleLocationChange}
            fieldClassName="max-md:border-transparent max-md:shadow-float"
          />
          <button
            type="button"
            onClick={() => setFiltersOpen(true)}
            aria-haspopup="dialog"
            aria-label={
              activeFilterCount > 0
                ? `Filters, ${activeFilterCount} active`
                : "Filters"
            }
            className="relative grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-surface text-fg shadow-float focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 md:border md:border-line-strong md:shadow-none lg:hidden"
          >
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
                d="M4 6h10M18 6h2M4 12h4m4 0h8M4 18h12m4 0h0"
              />
              <circle cx="16" cy="6" r="2" />
              <circle cx="10" cy="12" r="2" />
              <circle cx="18" cy="18" r="2" />
            </svg>
            {activeFilterCount > 0 && (
              <span className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-primary-600 px-1 text-[11px] font-bold text-white ring-2 ring-surface">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        <div className="hidden min-h-0 flex-1 overflow-y-auto px-5 py-6 lg:block">
          <FilterControls filters={filters} onFiltersChange={setFilters} />
        </div>

        <div className="hidden border-t border-line px-5 py-4 lg:block">
          <a
            href="https://github.com/with-ours/hospital-search/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded text-sm text-fg-subtle hover:text-fg focus-visible:outline-2 focus-visible:outline-primary-500"
          >
            <svg
              className="h-5 w-5"
              fill="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                clipRule="evenodd"
              />
            </svg>
            View on GitHub
          </a>
        </div>
      </aside>

      {/* Grid items on tablet and desktop (display: contents). */}
      <main className="max-md:absolute max-md:inset-0 md:contents">
        <ResultsPanel
          snap={snap}
          onSnapChange={applySnap}
          getSnapHeights={getSnapHeights}
          onDragHeight={handleDragHeight}
          scrollRef={listRef}
          header={
            <div className="relative px-4 pt-1 pb-3 side:pt-3 md:border-b md:border-line md:px-5 md:pt-5 md:pb-4">
              {/* Keyboard users would otherwise tab through every card to
                  reach the map. */}
              <button
                type="button"
                onClick={() => mapRegionRef.current?.focus()}
                className="sr-only rounded-md bg-primary-600 px-3 py-1.5 text-sm font-semibold text-white focus:not-sr-only focus:absolute focus:top-2 focus:right-3 focus:z-10"
              >
                Skip to map
              </button>
              <h2 className="text-lg font-semibold text-fg" aria-live="polite">
                {resultLabel}
              </h2>
              <p className="truncate text-sm text-fg-subtle">
                Within {filters.distance}{" "}
                {filters.distance === 1 ? "mile" : "miles"} of {location.label}
              </p>
            </div>
          }
        >
          {hospitals.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="font-medium text-fg">Nothing matches here.</p>
              <p className="mt-1 text-sm text-fg-subtle">
                {filters.distance < 50 || filters.categories.length > 0
                  ? "Widen the search or show every facility type."
                  : "The sample data doesn't cover this area yet."}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {filters.distance < 50 && (
                  <button
                    type="button"
                    onClick={() => setFilters({ ...filters, distance: 50 })}
                    className="h-10 rounded-lg border border-line-strong px-3.5 text-sm font-semibold text-fg hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary-500"
                  >
                    Search 50 miles
                  </button>
                )}
                {filters.categories.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilters({ ...filters, categories: [] })}
                    className="h-10 rounded-lg border border-line-strong px-3.5 text-sm font-semibold text-fg hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary-500"
                  >
                    Show all types
                  </button>
                )}
                {filters.distance === 50 && filters.categories.length === 0 && (
                  <button
                    type="button"
                    onClick={() => handleLocationChange(DEFAULT_LOCATION)}
                    className="h-10 rounded-lg border border-line-strong px-3.5 text-sm font-semibold text-fg hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary-500"
                  >
                    Search New York instead
                  </button>
                )}
              </div>
            </div>
          ) : (
            <ResultCards
              hospitals={hospitals}
              selectedHospitalId={selectedHospitalId}
              routeHospitalId={visibleRoute?.hospital.PlaceId ?? null}
              loadingRouteForId={routeLoadingId}
              scrollRequest={scrollRequest}
              onHospitalSelect={handleCardSelect}
              onGetDirections={handleGetDirections}
              scrollContainer={listRef}
            />
          )}
        </ResultsPanel>

        <section
          ref={mapRegionRef}
          tabIndex={-1}
          aria-label="Map"
          className="absolute inset-0 outline-none md:relative md:inset-auto md:col-start-2 md:row-span-2 md:row-start-1 lg:col-start-3 lg:row-span-1"
        >
          <MapContainer
            hospitals={hospitals}
            selectedHospitalId={selectedHospitalId}
            userLocation={location.position}
            focusRequest={focusRequest}
            routeData={visibleRoute?.data ?? null}
            getPadding={getPadding}
            onMarkerClick={handleMarkerClick}
            layoutKey={
              viewport ? `${viewport.layout}:${viewport.height}` : "pending"
            }
          />

          {(missingApiKey || notice) && (
            <div className="pointer-events-none absolute inset-x-3 top-[calc(var(--map-inset-top,0px)+0.5rem)] z-10 flex flex-col items-center gap-2 side:left-[calc(min(22rem,50vw)+env(safe-area-inset-left,0px)+0.75rem)]! md:top-4">
              {missingApiKey && (
                <p className="rounded-lg border border-amber-400/60 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 shadow-float dark:bg-amber-950 dark:text-amber-200">
                  Map API key isn't configured, so the map can't load.
                </p>
              )}
              {notice && (
                <p
                  role="alert"
                  className="pointer-events-auto rounded-lg bg-surface px-3 py-2 text-sm font-medium text-red-700 shadow-float dark:text-red-300"
                >
                  {notice}
                </p>
              )}
            </div>
          )}

          {visibleRoute && !(sheetHeight !== null && snap === "full") && (
            <RouteSummary
              hospitalName={visibleRoute.hospital.Title}
              route={visibleRoute.data}
              onClear={handleClearRoute}
            />
          )}
        </section>
      </main>

      <FiltersDialog
        open={filtersOpen}
        onClose={closeFilters}
        filters={filters}
        onFiltersChange={setFilters}
        resultCount={hospitals.length}
      />
    </div>
  );
}
