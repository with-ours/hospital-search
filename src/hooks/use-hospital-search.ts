"use client";

import { useMemo } from "react";
import type { FilterState } from "@/components/filter-controls";
import { sampleHospitals } from "@/lib/sample-hospitals";
import type { Hospital, Position } from "@/lib/types";

function calculateDistance(pos1: Position, pos2: Position): number {
  const [lng1, lat1] = pos1;
  const [lng2, lat2] = pos2;
  const R = 3959; // Earth radius in miles
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function filterHospitals(
  hospitals: Hospital[],
  filters: FilterState,
  center: Position,
): Hospital[] {
  const byCategory =
    filters.categories.length > 0
      ? hospitals.filter((h) => filters.categories.includes(h.category ?? ""))
      : hospitals;

  return byCategory
    .map((h) => ({ ...h, Distance: calculateDistance(center, h.Position) }))
    .filter((h) => h.Distance <= filters.distance)
    .sort((a, b) => a.Distance - b.Distance);
}

/** Sample hospitals within the filter distance of `center`, nearest first. */
export function useHospitalSearch(
  filters: FilterState,
  center: Position,
): Hospital[] {
  return useMemo(
    () => filterHospitals(sampleHospitals, filters, center),
    [filters, center],
  );
}
