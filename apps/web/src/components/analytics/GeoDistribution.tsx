"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { ApiError } from "@/lib/api";
import { useGeographicAnalytics } from "@/hooks/useAnalytics";
import styles from "../../../app/(dashboard)/analytics/analytics.module.css";

interface GeoDistributionProps {
  selectedCountry?: string;
}

const GlobeIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="10" />
    <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
    <path d="M2 12h20" />
  </svg>
);

const AlertIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="10" />
    <line x1="12" y1="8" x2="12" y2="12" />
    <line x1="12" y1="16" x2="12.01" y2="16" />
  </svg>
);

export const GeoDistribution = ({
  selectedCountry = "all",
}: GeoDistributionProps) => {
  const { data, isLoading, isError, error, isFetching, refetch } =
    useGeographicAnalytics();

  const sortedCountries = useMemo(() => {
    if (!data || data.length === 0) return [];
    const sorted = [...data].sort((a, b) => {
      if (b.clicks !== a.clicks) {
        return b.clicks - a.clicks;
      }
      return a.country.localeCompare(b.country);
    });

    if (selectedCountry && selectedCountry !== "all") {
      return sorted.filter((item) => item.country === selectedCountry);
    }

    return sorted;
  }, [data, selectedCountry]);

  const isUpgradeRequired = error instanceof ApiError && error.status === 403;

  return (
    <div className={styles.card}>
      <h3 className={styles.chartTitle}>Geographic distribution</h3>

      {isLoading && (
        <div aria-busy="true" aria-label="Loading geographic analytics">
          <div className={styles.geoSkeletonMap} />
          <div className={styles.geoSkeletonList}>
            <div className={styles.geoSkeletonRow}>
              <div className={styles.geoSkeletonBar} style={{ width: "48%" }} />
              <div className={styles.geoSkeletonBar} style={{ width: "22%" }} />
            </div>
            <div className={styles.geoSkeletonRow}>
              <div className={styles.geoSkeletonBar} style={{ width: "56%" }} />
              <div className={styles.geoSkeletonBar} style={{ width: "18%" }} />
            </div>
            <div className={styles.geoSkeletonRow}>
              <div className={styles.geoSkeletonBar} style={{ width: "40%" }} />
              <div className={styles.geoSkeletonBar} style={{ width: "20%" }} />
            </div>
          </div>
        </div>
      )}

      {!isLoading && isError && (
        <div className={styles.geoStateBox} role={isUpgradeRequired ? "status" : "alert"}>
          <div
            className={`${styles.geoStateIcon} ${
              isUpgradeRequired ? "" : styles.geoStateIconError
            }`}
          >
            {isUpgradeRequired ? <GlobeIcon /> : <AlertIcon />}
          </div>
          <p className={styles.geoStateTitle}>
            {isUpgradeRequired
              ? "Geographic analytics requires an upgrade"
              : "Unable to load geographic data"}
          </p>
          <p className={styles.geoStateText}>
            {error?.message ||
              "An unexpected error occurred while fetching geographic analytics."}
          </p>
          <div className={styles.geoStateActions}>
            {!isUpgradeRequired && (
              <button
                type="button"
                className={styles.geoRetryBtn}
                onClick={() => refetch()}
                disabled={isFetching}
              >
                {isFetching ? "Retrying..." : "Retry"}
              </button>
            )}
            {isUpgradeRequired && (
              <Link href="/billing" className={styles.geoUpgradeLink}>
                View plans
              </Link>
            )}
          </div>
        </div>
      )}

      {!isLoading && !isError && sortedCountries.length === 0 && (
        <div className={styles.geoStateBox}>
          <div className={styles.geoStateIcon}>
            <GlobeIcon />
          </div>
          <p className={styles.geoStateTitle}>
            No geographic data available yet.
          </p>
          <p className={styles.geoStateText}>
            {selectedCountry !== "all"
              ? "No recorded clicks match the selected country filter."
              : "Geographic click insights will appear here once your links receive traffic."}
          </p>
        </div>
      )}

      {!isLoading && !isError && sortedCountries.length > 0 && (
        <>
          <div className={styles.mapPlaceholder}>
            <svg
              width="100%"
              height="100"
              viewBox="0 0 240 100"
              fill="none"
              preserveAspectRatio="xMidYMid meet"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              {/* Simplified continent blobs */}
              <path
                d="M15 55 Q30 35 55 40 Q75 45 85 38 Q95 32 100 40 Q105 50 90 58 Q70 65 50 60 Q30 62 15 55Z"
                className={styles.mapContinent}
              />
              <path
                d="M110 30 Q130 22 150 28 Q168 34 172 45 Q175 56 162 62 Q145 68 128 62 Q112 55 110 44 Q108 37 110 30Z"
                className={styles.mapContinent}
              />
              <path
                d="M155 50 Q165 42 178 46 Q188 50 190 58 Q192 66 182 70 Q170 74 160 68 Q152 62 155 50Z"
                className={styles.mapContinent}
              />
              <path
                d="M175 20 Q190 16 205 20 Q218 26 220 36 Q222 46 212 50 Q200 53 188 47 Q178 40 175 30 Q174 25 175 20Z"
                className={styles.mapContinent}
              />
              {/* Highlight dots representing active geographic distribution */}
              <circle cx="140" cy="46" r="4" fill="var(--primary)" opacity="0.8" />
              {sortedCountries.length > 1 && (
                <circle cx="55" cy="46" r="3.5" fill="var(--primary)" opacity="0.6" />
              )}
              {sortedCountries.length > 2 && (
                <circle cx="165" cy="54" r="3" fill="var(--primary)" opacity="0.45" />
              )}
            </svg>
          </div>

          <div className={styles.countryList}>
            {sortedCountries.map((item) => (
              <div
                key={`${item.country}-${item.countryCode ?? "none"}`}
                className={styles.countryRow}
              >
                <span className={styles.countryMeta}>
                  <span className={styles.countryName} title={item.country}>
                    {item.country}
                  </span>
                  {item.countryCode && (
                    <span className={styles.countryCode}>
                      {item.countryCode}
                    </span>
                  )}
                </span>
                <span className={styles.countryValue}>
                  {item.clicks.toLocaleString()}{" "}
                  {item.clicks === 1 ? "click" : "clicks"}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
