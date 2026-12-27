"use client";

import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";
import {
  analyticsApi,
  GeographicAnalyticsItem,
} from "@/lib/analytics-api";

export const analyticsKeys = {
  all: ["analytics"] as const,
  geography: () => [...analyticsKeys.all, "geography"] as const,
};

/**
 * Fetches aggregated geographic click analytics for the authenticated user.
 */
export function useGeographicAnalytics() {
  return useQuery<GeographicAnalyticsItem[], Error>({
    queryKey: analyticsKeys.geography(),
    queryFn: () => analyticsApi.getGeographicAnalytics(),
    staleTime: 30 * 1000,
    retry: (failureCount, error) => {
      if (
        error instanceof ApiError &&
        (error.status === 401 || error.status === 403)
      ) {
        return false;
      }
      return failureCount < 1;
    },
  });
}
