"use client";

import * as maplibregl from "maplibre-gl";
import { useEffect, useLayoutEffect, useRef } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import "./map-container.css";
import type { Hospital, Position, RouteData } from "@/lib/types";

export interface MapPadding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface MapContainerProps {
  hospitals: Hospital[];
  selectedHospitalId: string | null;
  /** The user's search location. Show a distinct "you are here" marker (blue dot with soft halo, the platform convention). When it changes after mount, ease the map to it (zoom 13). */
  userLocation: Position;
  /** Incremented by the parent when it wants the selected hospital brought into view (card tap, marker tap on mobile). On change (not on mount): if the selected marker is not inside the visible area (map canvas minus getPadding()), ease to it with that padding; zoom to max(current, 14). Don't move if already comfortably visible. */
  focusRequest: number;
  /** Draw the route line when non-null and fitBounds to it with getPadding(); remove it when null. Must survive style switches (light/dark). */
  routeData: RouteData | null;
  /** Pixels of the map covered by floating UI right now; call it at animation time, never cache. */
  getPadding: () => MapPadding;
  /** Identity may change every render: keep it in a ref; never recreate markers because of it. */
  onMarkerClick: (hospital: Hospital) => void;
  /** Changes when the floating UI around the map is laid out differently (rotation, breakpoint); the map then re-applies getPadding() so its center stays in the visible area. */
  layoutKey: string;
}

// Turbopack hashes maplibre's worker and its shared chunk independently without
// rewriting the worker's relative import of the shared file, so the default
// worker URL 404s. Serve the pair from /public instead.
maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

type ColorScheme = "Light" | "Dark";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const INITIAL_ZOOM = 13;
const USER_LOCATION_ZOOM = 13;
const FOCUS_MIN_ZOOM = 14;
const ROUTE_MAX_ZOOM = 16;
/** A marker this close to the edge of the visible area counts as out of view. */
const FOCUS_MARGIN_PX = 32;
/** Room past the floating UI to leave around a fitted route. */
const ROUTE_FIT_MARGIN_PX = 48;
/** Never let padding squeeze the visible area below this many pixels per axis. */
const MIN_VISIBLE_PX = 64;
/** Pointer travel beyond this between press and release is a pan, not a tap. */
const TAP_TOLERANCE_PX = 6;
const CAMERA_DURATION_MS = 700;

const ROUTE_SOURCE_ID = "route-line";
const ROUTE_CASING_LAYER_ID = "route-line-casing";
const ROUTE_LAYER_ID = "route-line-layer";

const ROUTE_COLORS: Record<ColorScheme, { line: string; casing: string }> = {
  Light: { line: "#2563eb", casing: "#ffffff" },
  Dark: { line: "#60a5fa", casing: "#0b1220" },
};

interface MarkerEntry {
  marker: maplibregl.Marker;
  element: HTMLButtonElement;
  hospital: Hospital;
}

function currentColorScheme(): ColorScheme {
  return window.matchMedia(DARK_QUERY).matches ? "Dark" : "Light";
}

function prefersReducedMotion(): boolean {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function cameraDuration(): number {
  return prefersReducedMotion() ? 0 : CAMERA_DURATION_MS;
}

/**
 * Sanitizes the parent's padding and shrinks it proportionally when it would
 * leave less than MIN_VISIBLE_PX of map on an axis (e.g. a fully expanded
 * sheet), so camera math never gets a negative viewport.
 */
function safePadding(
  map: maplibregl.Map,
  getPadding: () => MapPadding,
  extra = 0,
): MapPadding {
  let raw: Partial<MapPadding> | null = null;
  try {
    raw = getPadding();
  } catch (error) {
    console.error("getPadding threw; using no padding.", error);
  }
  const clean = (n: number | undefined) =>
    Number.isFinite(n) && (n as number) > 0 ? (n as number) : 0;
  const pad: MapPadding = {
    top: clean(raw?.top) + extra,
    bottom: clean(raw?.bottom) + extra,
    left: clean(raw?.left) + extra,
    right: clean(raw?.right) + extra,
  };
  const container = map.getContainer();
  const width = container.clientWidth;
  const height = container.clientHeight;
  const shrinkToFit = (
    a: number,
    b: number,
    size: number,
  ): [number, number] => {
    const room = Math.max(0, size - MIN_VISIBLE_PX);
    const total = a + b;
    if (total <= room || total === 0) return [a, b];
    const scale = room / total;
    return [a * scale, b * scale];
  };
  [pad.left, pad.right] = shrinkToFit(pad.left, pad.right, width);
  [pad.top, pad.bottom] = shrinkToFit(pad.top, pad.bottom, height);
  return pad;
}

function styleUrlFor(scheme: ColorScheme): string | null {
  const apiKey = process.env.NEXT_PUBLIC_LOCATION_SERVICES_API_KEY;
  const baseUrl =
    process.env.NEXT_PUBLIC_LOCATION_SERVICES_BASE_URL ||
    "http://localhost:3001/location-services";

  if (!apiKey) {
    console.warn("Location Services API key not found");
    return null;
  }

  return `${baseUrl}/v2/styles/Standard/descriptor?key=${apiKey}&color-scheme=${scheme}`;
}

// Derived from maplibre so no direct dependency on @types/geojson is needed.
type RouteGeoJSON = Parameters<maplibregl.GeoJSONSource["setData"]>[0];

function routeFeature(route: RouteData): RouteGeoJSON {
  return {
    type: "Feature",
    properties: {},
    geometry: { type: "LineString", coordinates: route.coordinates },
  };
}

function removeRoute(map: maplibregl.Map) {
  if (map.getLayer(ROUTE_LAYER_ID)) map.removeLayer(ROUTE_LAYER_ID);
  if (map.getLayer(ROUTE_CASING_LAYER_ID)) {
    map.removeLayer(ROUTE_CASING_LAYER_ID);
  }
  if (map.getSource(ROUTE_SOURCE_ID)) map.removeSource(ROUTE_SOURCE_ID);
}

/**
 * Makes the map's route layers match `route`. Idempotent, so it runs both when
 * the route changes and after every style (re)load, which drops our layers.
 * Callers must only call it once the style has loaded.
 */
function syncRoute(
  map: maplibregl.Map,
  route: RouteData | null,
  scheme: ColorScheme,
) {
  if (!route || route.coordinates.length < 2) {
    removeRoute(map);
    return;
  }

  const existing = map.getSource<maplibregl.GeoJSONSource>(ROUTE_SOURCE_ID);
  if (existing) {
    void existing.setData(routeFeature(route));
    return;
  }

  map.addSource(ROUTE_SOURCE_ID, {
    type: "geojson",
    data: routeFeature(route),
  });

  // Draw above every road (and other line/fill) layer but under the labels
  // that follow them, so the route is solid and street names stay readable.
  // The Standard style puts ferry labels before its roads, so "the first
  // symbol layer" would bury the route under the streets.
  const order = map.getLayersOrder();
  const lastGeometry = order.findLastIndex((id) => {
    const type = map.getLayer(id)?.type;
    return type === "line" || type === "fill" || type === "fill-extrusion";
  });
  const beforeId = order
    .slice(lastGeometry + 1)
    .find((id) => map.getLayer(id)?.type === "symbol");
  const colors = ROUTE_COLORS[scheme];
  const width = (base: number): maplibregl.ExpressionSpecification => [
    "interpolate",
    ["linear"],
    ["zoom"],
    10,
    base * 0.6,
    14,
    base,
    18,
    base * 1.8,
  ];

  map.addLayer(
    {
      id: ROUTE_CASING_LAYER_ID,
      type: "line",
      source: ROUTE_SOURCE_ID,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": colors.casing,
        "line-width": width(9),
        "line-opacity": 0.9,
      },
    },
    beforeId,
  );
  map.addLayer(
    {
      id: ROUTE_LAYER_ID,
      type: "line",
      source: ROUTE_SOURCE_ID,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": colors.line, "line-width": width(5) },
    },
    beforeId,
  );
}

function createHospitalMarkerElement(): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "hospital-marker";
  const dot = document.createElement("span");
  dot.className = "hospital-marker__dot";
  dot.setAttribute("aria-hidden", "true");
  button.append(dot);
  return button;
}

function setMarkerSelected(element: HTMLButtonElement, selected: boolean) {
  element.dataset.selected = selected ? "true" : "false";
  element.setAttribute("aria-pressed", selected ? "true" : "false");
}

function createUserLocationElement(): HTMLDivElement {
  const root = document.createElement("div");
  root.className = "user-location-marker";
  root.setAttribute("role", "img");
  root.setAttribute("aria-label", "Search location");
  const halo = document.createElement("span");
  halo.className = "user-location-marker__halo";
  const dot = document.createElement("span");
  dot.className = "user-location-marker__dot";
  root.append(halo, dot);
  return root;
}

function positionKey([lng, lat]: Position): string {
  return `${lng},${lat}`;
}

export function MapContainer({
  hospitals,
  selectedHospitalId,
  userLocation,
  focusRequest,
  routeData,
  getPadding,
  onMarkerClick,
  layoutKey,
}: MapContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Null whenever there is no live map (before mount, after unmount, or with
  // no API key). Every callback re-reads it, so work scheduled before an
  // unmount finds null and stops.
  const mapRef = useRef<maplibregl.Map | null>(null);
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const markersRef = useRef(new Map<string, MarkerEntry>());
  // True between a style's `style.load` and the next setStyle. Not
  // map.isStyleLoaded(): that also waits for every tile, so it is false for
  // seconds after the style itself is ready to take sources and layers.
  const styleReadyRef = useRef(false);
  const schemeRef = useRef<ColorScheme>("Light");

  // Latest props, for map callbacks and effects that must not re-run (or
  // rebuild markers) when these change identity.
  const onMarkerClickRef = useRef(onMarkerClick);
  const getPaddingRef = useRef(getPadding);
  const selectedIdRef = useRef(selectedHospitalId);
  const userLocationRef = useRef(userLocation);
  const routeDataRef = useRef(routeData);
  useLayoutEffect(() => {
    onMarkerClickRef.current = onMarkerClick;
    getPaddingRef.current = getPadding;
    selectedIdRef.current = selectedHospitalId;
    userLocationRef.current = userLocation;
    routeDataRef.current = routeData;
  });

  // Values the map was last moved for, so effects act on changes and not on
  // mount (or StrictMode's second mount).
  const lastUserLocationKeyRef = useRef(positionKey(userLocation));
  const lastFocusRequestRef = useRef(focusRequest);
  const lastFittedRouteRef = useRef<RouteData | null>(null);
  const lastLayoutKeyRef = useRef(layoutKey);

  // Create the map once per mount; tear everything down on unmount.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Pick the scheme before constructing so dark mode never flashes a light
    // style first.
    let scheme = currentColorScheme();
    const styleUrl = styleUrlFor(scheme);
    if (!styleUrl) return;
    schemeRef.current = scheme;

    const mapInstance = new maplibregl.Map({
      container,
      style: styleUrl,
      center: userLocationRef.current,
      zoom: INITIAL_ZOOM,
      attributionControl: false,
      // Pinch-zoom, pan, and two-finger rotate stay; a two-finger vertical
      // drag tilting the map is mostly accidental on phones.
      touchPitch: false,
      cooperativeGestures: false,
      // Default, stated for clarity: maplibre observes the container with a
      // ResizeObserver, which covers orientation changes and the sheet or
      // sidebar resizing the map.
      trackResize: true,
      // The upstream Standard style ships filters with null operands, so the
      // validator logs a warning per layer. Keep validation in dev, where it
      // still catches mistakes in the layers we add ourselves.
      validateStyle: process.env.NODE_ENV !== "production",
    });
    mapRef.current = mapInstance;
    lastUserLocationKeyRef.current = positionKey(userLocationRef.current);

    // Nothing has rendered yet, so this places the start position inside the
    // area the floating UI leaves uncovered without a visible jump.
    mapInstance.jumpTo({
      padding: safePadding(mapInstance, getPaddingRef.current),
    });

    mapInstance.addControl(
      new maplibregl.NavigationControl({ visualizePitch: false }),
      "top-right",
    );

    userMarkerRef.current = new maplibregl.Marker({
      element: createUserLocationElement(),
    })
      .setLngLat(userLocationRef.current)
      .addTo(mapInstance);

    mapInstance.on("style.load", () => {
      if (mapRef.current !== mapInstance) return;
      styleReadyRef.current = true;
      syncRoute(mapInstance, routeDataRef.current, schemeRef.current);
    });

    // Without a listener maplibre logs every failed tile as console.error.
    mapInstance.on("error", (event) => {
      console.warn("Map error:", event.error?.message ?? event);
    });

    mapInstance.on("webglcontextlost", () => {
      console.warn(
        "Map WebGL context lost; waiting for the browser to restore it.",
      );
    });
    mapInstance.on("webglcontextrestored", () => {
      console.info("Map WebGL context restored.");
    });

    const darkQuery = window.matchMedia(DARK_QUERY);
    const onSchemeChange = () => {
      if (mapRef.current !== mapInstance) return;
      const next = currentColorScheme();
      if (next === scheme) return;
      const nextUrl = styleUrlFor(next);
      if (!nextUrl) return;
      scheme = next;
      schemeRef.current = next;
      styleReadyRef.current = false;
      // A full reload (not a diff) so `style.load` reliably fires and the
      // route is re-added with colors for the new scheme.
      mapInstance.setStyle(nextUrl, { diff: false });
    };
    darkQuery.addEventListener("change", onSchemeChange);

    const markers = markersRef.current;
    return () => {
      darkQuery.removeEventListener("change", onSchemeChange);
      for (const entry of markers.values()) entry.marker.remove();
      markers.clear();
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      mapRef.current = null;
      styleReadyRef.current = false;
      lastFittedRouteRef.current = null;
      mapInstance.remove();
    };
  }, []);

  // Reconcile hospital markers by PlaceId: reuse what is already on the map,
  // add new ones, remove missing ones.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers = markersRef.current;
    const seen = new Set<string>();

    for (const hospital of hospitals) {
      const id = hospital.PlaceId;
      if (seen.has(id)) continue;
      seen.add(id);

      const existing = markers.get(id);
      if (existing) {
        existing.hospital = hospital;
        existing.marker.setLngLat(hospital.Position);
        existing.element.setAttribute("aria-label", hospital.Title);
        continue;
      }

      const element = createHospitalMarkerElement();
      element.setAttribute("aria-label", hospital.Title);
      setMarkerSelected(element, selectedIdRef.current === id);

      const entry: MarkerEntry = {
        marker: new maplibregl.Marker({ element }).setLngLat(hospital.Position),
        element,
        hospital,
      };

      // A drag that starts on a marker moves the marker with the map, so the
      // release can land on the same element and fire `click`. Ignore those.
      let pressAt: { x: number; y: number } | null = null;
      element.addEventListener("pointerdown", (event) => {
        pressAt = { x: event.clientX, y: event.clientY };
      });
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        const start = pressAt;
        pressAt = null;
        // detail 0: keyboard activation, which has no press position.
        if (start && event.detail !== 0) {
          const moved = Math.hypot(
            event.clientX - start.x,
            event.clientY - start.y,
          );
          if (moved > TAP_TOLERANCE_PX) return;
        }
        if (mapRef.current !== map) return;
        onMarkerClickRef.current(entry.hospital);
      });
      // Keep a double tap on a marker from zooming the map.
      element.addEventListener("dblclick", (event) => {
        event.stopPropagation();
      });

      entry.marker.addTo(map);
      markers.set(id, entry);
    }

    for (const [id, entry] of markers) {
      if (!seen.has(id)) {
        entry.marker.remove();
        markers.delete(id);
      }
    }
  }, [hospitals]);

  // Selection only toggles state on existing markers.
  useEffect(() => {
    for (const [id, entry] of markersRef.current) {
      setMarkerSelected(entry.element, id === selectedHospitalId);
    }
  }, [selectedHospitalId]);

  // Move the "you are here" marker; ease to it when it changes after mount.
  const [userLng, userLat] = userLocation;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const position: Position = [userLng, userLat];
    userMarkerRef.current?.setLngLat(position);

    const key = positionKey(position);
    if (key === lastUserLocationKeyRef.current) return;
    lastUserLocationKeyRef.current = key;

    map.easeTo({
      center: position,
      zoom: USER_LOCATION_ZOOM,
      padding: safePadding(map, getPaddingRef.current),
      duration: cameraDuration(),
    });
  }, [userLng, userLat]);

  // Camera moves store their padding on the map. When the floating UI moves
  // (say a phone rotates from bottom sheet to side panel), swap in the new
  // padding so the center lands in the area that is still visible.
  useEffect(() => {
    if (layoutKey === lastLayoutKeyRef.current) return;
    lastLayoutKeyRef.current = layoutKey;
    const map = mapRef.current;
    if (!map) return;
    map.jumpTo({ padding: safePadding(map, getPaddingRef.current) });
  }, [layoutKey]);

  // Bring the selected hospital into view when the parent asks.
  useEffect(() => {
    if (focusRequest === lastFocusRequestRef.current) return;
    lastFocusRequestRef.current = focusRequest;

    const map = mapRef.current;
    const id = selectedIdRef.current;
    if (!map || !id) return;
    const entry = markersRef.current.get(id);
    if (!entry) return;

    const lngLat = entry.marker.getLngLat();
    const padding = safePadding(map, getPaddingRef.current);
    const container = map.getContainer();
    const point = map.project(lngLat);
    const visible =
      point.x >= padding.left + FOCUS_MARGIN_PX &&
      point.x <= container.clientWidth - padding.right - FOCUS_MARGIN_PX &&
      point.y >= padding.top + FOCUS_MARGIN_PX &&
      point.y <= container.clientHeight - padding.bottom - FOCUS_MARGIN_PX;
    if (visible) return;

    map.easeTo({
      center: lngLat,
      zoom: Math.max(map.getZoom(), FOCUS_MIN_ZOOM),
      padding,
      duration: cameraDuration(),
    });
  }, [focusRequest]);

  // Draw (or remove) the route, and fit the camera to each new route.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Before the style is ready, the `style.load` handler draws it instead.
    if (styleReadyRef.current) {
      syncRoute(map, routeData, schemeRef.current);
    }

    if (!routeData || routeData.coordinates.length === 0) {
      lastFittedRouteRef.current = null;
      return;
    }
    if (lastFittedRouteRef.current === routeData) return;
    lastFittedRouteRef.current = routeData;

    const bounds = new maplibregl.LngLatBounds();
    for (const coord of routeData.coordinates) bounds.extend(coord);
    map.fitBounds(bounds, {
      padding: safePadding(map, getPaddingRef.current, ROUTE_FIT_MARGIN_PX),
      // Replace the map's stored padding instead of adding to it.
      absolutePadding: true,
      maxZoom: ROUTE_MAX_ZOOM,
      duration: cameraDuration(),
    });
  }, [routeData]);

  return <div ref={containerRef} className="map-root" />;
}
