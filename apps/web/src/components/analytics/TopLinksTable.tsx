"use client";

import React from "react";
import Link from "next/link";
import styles from "../../../app/(dashboard)/analytics/analytics.module.css";

export interface TopLinkItem {
  id: string;
  rank: string;
  shortUrl: string;
  destination: string;
  clicks: number;
  percentage: string;
}

interface TopLinksTableProps {
  data: TopLinkItem[];
  isLoading?: boolean;
  isError?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  isFetching?: boolean;
  isFiltered?: boolean;
}

const LinkIcon = () => (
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
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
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

export const TopLinksTable = ({
  data,
  isLoading = false,
  isError = false,
  errorMessage,
  onRetry,
  isFetching = false,
  isFiltered = false,
}: TopLinksTableProps) => {
  return (
    <div className={styles.card}>
      <div className={styles.headerText}>
        <h3 className={styles.chartTitle}>Top links</h3>
        <p className={styles.chartSubtitle}>
          Click counts recorded across your shortened links
        </p>
      </div>

      {isLoading && (
        <div
          className={styles.linksSkeletonList}
          aria-busy="true"
          aria-label="Loading top links"
        >
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className={styles.linksSkeletonRow}>
              <div className={styles.geoSkeletonBar} style={{ width: "28px" }} />
              <div className={styles.linksSkeletonText}>
                <div
                  className={styles.geoSkeletonBar}
                  style={{ width: "45%" }}
                />
                <div
                  className={styles.geoSkeletonBar}
                  style={{ width: "70%", height: "11px" }}
                />
              </div>
              <div className={styles.geoSkeletonBar} style={{ width: "64px" }} />
            </div>
          ))}
        </div>
      )}

      {!isLoading && isError && (
        <div className={styles.geoStateBox} role="alert">
          <div className={`${styles.geoStateIcon} ${styles.geoStateIconError}`}>
            <AlertIcon />
          </div>
          <p className={styles.geoStateTitle}>Unable to load link analytics</p>
          <p className={styles.geoStateText}>
            {errorMessage ||
              "An unexpected error occurred while fetching your links."}
          </p>
          {onRetry && (
            <div className={styles.geoStateActions}>
              <button
                type="button"
                className={styles.geoRetryBtn}
                onClick={onRetry}
                disabled={isFetching}
              >
                {isFetching ? "Retrying..." : "Retry"}
              </button>
            </div>
          )}
        </div>
      )}

      {!isLoading && !isError && data.length === 0 && (
        <div className={styles.geoStateBox}>
          <div className={styles.geoStateIcon}>
            <LinkIcon />
          </div>
          <p className={styles.geoStateTitle}>
            {isFiltered ? "No matching link found." : "No link data available yet."}
          </p>
          <p className={styles.geoStateText}>
            {isFiltered
              ? "Select another link or reset the link filter to view all links."
              : "Create your first short link to start tracking clicks."}
          </p>
          {!isFiltered && (
            <div className={styles.geoStateActions}>
              <Link href="/links/create" className={styles.geoRetryBtn}>
                Create Link
              </Link>
            </div>
          )}
        </div>
      )}

      {!isLoading && !isError && data.length > 0 && (
        <div className={styles.linksTable}>
          {data.map((link) => (
            <div key={link.id} className={styles.linkRow}>
              <span className={styles.rank}>{link.rank}</span>
              <div className={styles.urlGroup}>
                <Link href={`/links/${link.id}`} className={styles.shortUrl}>
                  {link.shortUrl}
                </Link>
                <span className={styles.destUrl} title={link.destination}>
                  {link.destination}
                </span>
              </div>
              <div className={styles.linkRight}>
                <span className={styles.clickCount}>
                  {link.clicks.toLocaleString()}
                </span>
                <span className={styles.percentage}>{link.percentage}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
