"use client";

import { useEffect, useRef } from "react";
import type { Hospital } from "@/lib/types";
import { HospitalCard } from "./hospital-card";

interface ResultCardsProps {
  hospitals: Hospital[];
  selectedHospitalId: string | null;
  routeHospitalId: string | null;
  loadingRouteForId: string | null;
  /** Bumped by the parent to scroll the selected card into view. */
  scrollRequest: number;
  onHospitalSelect: (hospital: Hospital) => void;
  onGetDirections: (hospital: Hospital) => void;
  /** The scrolling element that holds this list. */
  scrollContainer: React.RefObject<HTMLDivElement | null>;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function ResultCards({
  hospitals,
  selectedHospitalId,
  routeHospitalId,
  loadingRouteForId,
  scrollRequest,
  onHospitalSelect,
  onGetDirections,
  scrollContainer,
}: ResultCardsProps) {
  const cardRefs = useRef(new Map<string, HTMLLIElement>());

  // Scroll inside the list only. scrollIntoView can also scroll the page's
  // fixed shell on iOS, which shifts the whole layout.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrollRequest is the trigger.
  useEffect(() => {
    const container = scrollContainer.current;
    const card = selectedHospitalId
      ? cardRefs.current.get(selectedHospitalId)
      : undefined;
    if (!container || !card) return;

    const containerRect = container.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const fullyVisible =
      cardRect.top >= containerRect.top &&
      cardRect.bottom <= containerRect.bottom;
    if (fullyVisible) return;

    container.scrollTo({
      top: container.scrollTop + (cardRect.top - containerRect.top) - 12,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, [scrollRequest]);

  return (
    <ul className="space-y-3 px-3 pt-1 md:pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-4">
      {hospitals.map((hospital) => (
        <li
          key={hospital.PlaceId}
          ref={(el) => {
            if (el) cardRefs.current.set(hospital.PlaceId, el);
            else cardRefs.current.delete(hospital.PlaceId);
          }}
        >
          <HospitalCard
            hospital={hospital}
            isSelected={selectedHospitalId === hospital.PlaceId}
            hasRoute={routeHospitalId === hospital.PlaceId}
            onSelect={() => onHospitalSelect(hospital)}
            onGetDirections={() => onGetDirections(hospital)}
            isLoadingRoute={loadingRouteForId === hospital.PlaceId}
          />
        </li>
      ))}
    </ul>
  );
}
