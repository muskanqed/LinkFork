"use client";

import React, { useState, useMemo } from "react";
import styles from "./analytics.module.css";
import { ApiError } from "@/lib/api";
import { KpiCard } from "@/components/analytics/KpiCard";
import { GeoDistribution } from "@/components/analytics/GeoDistribution";
import { TopLinksTable, TopLinkItem } from "@/components/analytics/TopLinksTable";
import { useUrlsWithClicks } from "@/hooks/useUrls";
import { useGeographicAnalytics } from "@/hooks/useAnalytics";

const ChevronDown = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m6 9 6 6 6-6" />
  </svg>
);

export default function AnalyticsPage() {
  const [selectedLink, setSelectedLink] = useState("all");
  const [selectedCountry, setSelectedCountry] = useState("all");

  const {
    urls,
    totalClicks,
    totalLinks,
    isLoading: isUrlsLoading,
    isFetching: isUrlsFetching,
    isError: isUrlsError,
    error: urlsError,
    refetch: refetchUrls,
  } = useUrlsWithClicks();

  const {
    data: geoData = [],
    isLoading: isGeoLoading,
    isError: isGeoError,
    error: geoError,
  } = useGeographicAnalytics();

  const isGeoUpgradeRequired =
    geoError instanceof ApiError && geoError.status === 403;

  const countryOptions = useMemo(() => {
    const list = [{ value: "all", label: "All countries" }];
    const seen = new Set<string>();
    for (const item of geoData) {
      if (item.country && !seen.has(item.country)) {
        seen.add(item.country);
        list.push({
          value: item.country,
          label: item.country,
        });
      }
    }
    return list;
  }, [geoData]);

  const linkOptions = useMemo(() => {
    const list = [{ value: "all", label: "All links" }];
    for (const u of urls) {
      list.push({
        value: u.id,
        label: u.shortUrl,
      });
    }
    return list;
  }, [urls]);

  const scopedUrls = useMemo(() => {
    if (selectedLink === "all") {
      return urls;
    }
    return urls.filter((u) => u.id === selectedLink);
  }, [urls, selectedLink]);

  const scopedTotalClicks = useMemo(() => {
    if (selectedLink === "all") {
      return totalClicks;
    }
    return scopedUrls.reduce((sum, u) => sum + u.clicks, 0);
  }, [selectedLink, totalClicks, scopedUrls]);

  const scopedLinkCount = selectedLink === "all" ? totalLinks : scopedUrls.length;

  const avgClicksPerLink = useMemo(() => {
    if (scopedLinkCount === 0) return "0";
    const avg = scopedTotalClicks / scopedLinkCount;
    return Number.isInteger(avg) ? avg.toLocaleString() : avg.toFixed(1);
  }, [scopedTotalClicks, scopedLinkCount]);

  const topLinks = useMemo<TopLinkItem[]>(() => {
    if (isUrlsLoading || isUrlsError || scopedUrls.length === 0) {
      return [];
    }

    const sorted = [...scopedUrls].sort((a, b) => b.clicks - a.clicks);

    return sorted.slice(0, 10).map((u, i) => ({
      id: u.id,
      rank: String(i + 1).padStart(2, "0"),
      shortUrl: u.shortUrl,
      destination: u.originalUrl,
      clicks: u.clicks,
      percentage:
        totalClicks > 0
          ? `${((u.clicks / totalClicks) * 100).toFixed(1)}%`
          : "0%",
    }));
  }, [isUrlsLoading, isUrlsError, scopedUrls, totalClicks]);

  const topCountryValue = useMemo(() => {
    if (isGeoError || geoData.length === 0) {
      return "—";
    }
    const filtered =
      selectedCountry !== "all"
        ? geoData.filter((item) => item.country === selectedCountry)
        : geoData;
    return filtered[0]?.country ?? "—";
  }, [geoData, isGeoError, selectedCountry]);

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <h1 className={styles.title}>Analytics</h1>
        <p className={styles.subtitle}>
          Understand how your links are performing across your entire account.
        </p>
      </header>

      <div className={styles.filters}>
        <div className={styles.filterWrapper}>
          <select
            className={styles.filter}
            value={selectedLink}
            onChange={(e) => setSelectedLink(e.target.value)}
            aria-label="Filter by link"
            disabled={isUrlsLoading}
          >
            {linkOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <span className={styles.filterChevron}>
            <ChevronDown />
          </span>
        </div>

        <div className={styles.filterWrapper}>
          <select
            className={styles.filter}
            value={selectedCountry}
            onChange={(e) => setSelectedCountry(e.target.value)}
            aria-label="Filter by country"
            disabled={isGeoLoading || isGeoUpgradeRequired}
          >
            {countryOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <span className={styles.filterChevron}>
            <ChevronDown />
          </span>
        </div>
      </div>

      <div className={styles.kpiGrid}>
        <KpiCard
          label="Total clicks"
          value={isUrlsError ? "—" : scopedTotalClicks.toLocaleString()}
          subtitle={
            isUrlsError
              ? "Unable to load click count"
              : selectedLink === "all"
                ? "Across all shortened links"
                : "For selected short link"
          }
          icon="clicks"
          isLoading={isUrlsLoading}
        />
        <KpiCard
          label={selectedLink === "all" ? "Total links" : "Selected links"}
          value={isUrlsError ? "—" : scopedLinkCount.toLocaleString()}
          subtitle={
            isUrlsError
              ? "Unable to load links"
              : "Active links in your account"
          }
          icon="links"
          isLoading={isUrlsLoading}
        />
        <KpiCard
          label="Avg. clicks / link"
          value={isUrlsError ? "—" : avgClicksPerLink}
          subtitle={
            isUrlsError ? "Unable to calculate average" : "Recorded clicks per link"
          }
          icon="avg"
          isLoading={isUrlsLoading}
        />
        <KpiCard
          label="Top country"
          value={isGeoUpgradeRequired ? "Pro+" : topCountryValue}
          subtitle={
            isGeoUpgradeRequired
              ? "Included on Pro & Business plans"
              : isGeoError
                ? "Geographic analytics unavailable"
                : "Highest click volume"
          }
          icon="country"
          isLoading={isGeoLoading}
        />
      </div>

      <div className={styles.analyticsContentGrid}>
        <GeoDistribution selectedCountry={selectedCountry} />
        <TopLinksTable
          data={topLinks}
          isLoading={isUrlsLoading}
          isError={isUrlsError}
          errorMessage={urlsError?.message}
          onRetry={refetchUrls}
          isFetching={isUrlsFetching}
          isFiltered={selectedLink !== "all"}
        />
      </div>
    </div>
  );
}
