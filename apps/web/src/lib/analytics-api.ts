import { ApiError, apiRequest } from "./api";

export interface GeographicAnalyticsItem {
  country: string;
  countryCode: string | null;
  clicks: number;
}

export interface GeographicAnalyticsResponse {
  success: boolean;
  message?: string;
  data: GeographicAnalyticsItem[];
}

function normalizeGeographicAnalytics(
  items: GeographicAnalyticsItem[]
): GeographicAnalyticsItem[] {
  return items
    .filter(
      (item): item is GeographicAnalyticsItem =>
        Boolean(item) &&
        typeof item.country === "string" &&
        item.country.trim().length > 0
    )
    .map((item) => ({
      country: item.country.trim(),
      countryCode:
        typeof item.countryCode === "string" &&
        item.countryCode.trim().length > 0
          ? item.countryCode.trim().toUpperCase()
          : null,
      clicks: Number.isFinite(Number(item.clicks)) ? Number(item.clicks) : 0,
    }))
    .sort((a, b) => {
      if (b.clicks !== a.clicks) {
        return b.clicks - a.clicks;
      }
      return a.country.localeCompare(b.country);
    });
}

export const analyticsApi = {
  getGeographicAnalytics: async (): Promise<GeographicAnalyticsItem[]> => {
    const response = await apiRequest<GeographicAnalyticsResponse>(
      "/analytics/geography",
      {
        method: "GET",
      }
    );

    if (!response || response.success === false || !Array.isArray(response.data)) {
      throw new ApiError(
        response?.message || "Failed to fetch geographic analytics",
        500,
        response
      );
    }

    return normalizeGeographicAnalytics(response.data);
  },
};
