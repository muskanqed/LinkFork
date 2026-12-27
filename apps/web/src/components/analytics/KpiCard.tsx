"use client";

import React from "react";
import styles from "../../../app/(dashboard)/analytics/analytics.module.css";

interface KpiCardProps {
  label: string;
  value: string;
  subtitle?: string | null;
  icon?: "clicks" | "links" | "avg" | "country";
  isLoading?: boolean;
}

const Icons: Record<NonNullable<KpiCardProps["icon"]>, React.ReactNode> = {
  clicks: (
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
      <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
    </svg>
  ),
  links: (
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
  ),
  avg: (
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
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  ),
  country: (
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
  ),
};

export const KpiCard = ({
  label,
  value,
  subtitle,
  icon,
  isLoading = false,
}: KpiCardProps) => {
  return (
    <div className={styles.kpiCard} aria-busy={isLoading || undefined}>
      <div className={styles.cardHeader}>
        <span className={styles.label}>{label}</span>
        <div className={styles.iconBox}>{icon && Icons[icon]}</div>
      </div>

      {isLoading ? (
        <div
          className={styles.kpiSkeletonValue}
          aria-label={`Loading ${label}`}
        />
      ) : (
        <div className={styles.value}>{value}</div>
      )}

      {subtitle && <div className={styles.kpiSubtitle}>{subtitle}</div>}
    </div>
  );
};
