"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { useCurrentUser } from "@/hooks/useAuth";
import { useUrlsWithClicks } from "@/hooks/useUrls";
import { formatRelativeTime } from "@/lib/utils";
import { LinkDetailModal } from "@/components/links/LinkDetailModal";
import styles from "./dashboard.module.css";

// ── Custom tooltip ────────────────────────────────────────────────────────────

interface CustomTooltipProps {
  active?: boolean;
  payload?: { value: number }[];
  label?: string;
}

const CustomTooltip = ({ active, payload, label }: CustomTooltipProps) => {
  if (active && payload && payload.length && payload[0]) {
    return (
      <div
        style={{
          backgroundColor: "var(--card-background, #fff)",
          padding: "8px 12px",
          border: "1px solid var(--border)",
          borderRadius: "8px",
          fontSize: "0.85rem",
          boxShadow: "0 4px 12px rgba(0, 0, 0, 0.08)",
          color: "var(--foreground)",
        }}
      >
        <p style={{ margin: 0, fontWeight: 600 }}>{label}</p>
        <p style={{ margin: "2px 0 0", color: "var(--muted)" }}>
          {payload[0].value.toLocaleString()} clicks
        </p>
      </div>
    );
  }
  return null;
};

export default function DashboardPage() {
  const [detailUrlId, setDetailUrlId] = useState<string | null>(null);

  const { data: user } = useCurrentUser();
  const { urls, totalLinks, totalClicks, isLoading, isError, error, refetch } =
    useUrlsWithClicks();

  const handleOpenDetail = (id: string) => {
    setDetailUrlId(id);
  };

  const handleCloseDetail = () => {
    setDetailUrlId(null);
  };

  const activeLinks = totalLinks;
  const avgClicksPerLink =
    totalLinks > 0 ? (totalClicks / totalLinks).toFixed(1) : "0";

  // Top Performing Links (Real data sorted by clicks desc)
  const topLinks = useMemo(() => {
    return [...urls]
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, 5);
  }, [urls]);

  // Recent Activity from real URLs
  const recentActivities = useMemo(() => {
    return [...urls]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
      .slice(0, 5)
      .map((u) => ({
        id: u.id,
        text: `Link created: ${u.shortUrl}`,
        time: formatRelativeTime(u.createdAt),
      }));
  }, [urls]);

  // Chart data based on top links click distribution (real backend totals)
  const chartData = useMemo(() => {
    return topLinks.map((tl) => ({
      name: tl.shortCode,
      clicks: tl.clicks,
    }));
  }, [topLinks]);

  const maxClicks = Math.max(
    10,
    ...chartData.map((d) => d.clicks)
  );
  const maxTick = Math.ceil(maxClicks / 10) * 10;
  const ticks = Array.from({ length: 5 }, (_, i) => Math.round((maxTick / 4) * i));

  return (
    <div className={styles.container}>
      {/* ── Greeting ── */}
      <div className={styles.greeting}>
        <div>
          <h1 className={styles.greetTitle}>
            Good morning{user?.name ? `, ${user.name}` : ""}
          </h1>
          <p className={styles.greetSub}>
            Here&apos;s what&apos;s happening with your links and performance.
          </p>
        </div>
        <Link href="/links/create" className={styles.createBtn}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          Create Link
        </Link>
      </div>

      {/* ── KPI cards ── */}
      {isError && !isLoading && (
        <div
          role="alert"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "1rem",
            padding: "0.875rem 1.25rem",
            borderRadius: "12px",
            border: "1px solid color-mix(in srgb, #dc2626 35%, transparent)",
            background: "color-mix(in srgb, #dc2626 10%, transparent)",
            color: "#b91c1c",
            fontSize: "0.9rem",
          }}
        >
          <span>{error?.message || "Failed to load dashboard metrics."}</span>
          <button
            type="button"
            onClick={() => refetch()}
            style={{
              padding: "0.4rem 0.9rem",
              borderRadius: "8px",
              border: "1px solid currentColor",
              background: "transparent",
              color: "inherit",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Retry
          </button>
        </div>
      )}

      <div className={styles.kpiGrid}>
        {/* Total clicks */}
        <div className={styles.kpiCard}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>Total clicks</span>
            <div className={styles.kpiIconBox}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
              </svg>
            </div>
          </div>
          <p className={styles.kpiValue}>
            {isLoading ? "…" : totalClicks.toLocaleString()}
          </p>
          <p className={styles.kpiTrend}>
            Across all your shortened links
          </p>
        </div>

        {/* Total links */}
        <div className={styles.kpiCard}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>Total links</span>
            <div className={styles.kpiIconBox}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
            </div>
          </div>
          <p className={styles.kpiValue}>
            {isLoading ? "…" : totalLinks.toLocaleString()}
          </p>
          <p className={styles.kpiTrend}>
            Active in your workspace
          </p>
        </div>

        {/* Active links */}
        <div className={styles.kpiCard}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>Active links</span>
            <div className={styles.kpiIconBox}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="2" />
                <path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14" />
              </svg>
            </div>
          </div>
          <p className={styles.kpiValue}>
            {isLoading ? "…" : activeLinks.toLocaleString()}
          </p>
          <p className={styles.kpiTrend}>
            Ready to route traffic
          </p>
        </div>

        {/* Average Clicks / Link */}
        <div className={styles.kpiCard}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>Avg clicks / link</span>
            <div className={styles.kpiIconBox}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
              </svg>
            </div>
          </div>
          <p className={styles.kpiValue}>
            {isLoading ? "…" : avgClicksPerLink}
          </p>
          <p className={styles.kpiTrend}>
            Calculated from verified clicks
          </p>
        </div>
      </div>

      {/* ── Main section: chart + activity ── */}
      <div className={styles.mainGrid}>
        {/* Clicks overview */}
        <div className={styles.chartCard}>
          <div className={styles.chartHeader}>
            <div>
              <h2 className={styles.chartTitle}>Top Links Click Distribution</h2>
              <p className={styles.chartSubtitle}>
                All-time verified click totals for your top links.
              </p>
            </div>
            <div className={styles.periodToggle}>
              <span
                className={`${styles.periodBtn} ${styles.periodBtnActive}`}
                title="Date-range timeseries filtering is not yet exposed by the backend API"
              >
                All time
              </span>
            </div>
          </div>
          <div className={styles.chartArea}>
            {isLoading ? (
              <div
                style={{
                  height: "280px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "var(--muted)",
                  fontSize: "0.9rem",
                }}
              >
                Loading click distribution…
              </div>
            ) : chartData.length === 0 ? (
              <div
                style={{
                  height: "280px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "var(--muted)",
                  fontSize: "0.9rem",
                  textAlign: "center",
                  padding: "0 1rem",
                }}
              >
                No click distribution data yet. Create a link to start tracking clicks.
              </div>
            ) : (
            <ResponsiveContainer width="100%" height={280}>
              <AreaChart
                data={chartData}
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="dashClicks" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="var(--border)"
                />
                <XAxis
                  dataKey="name"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "var(--muted)", fontSize: 11 }}
                  dy={8}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "var(--muted)", fontSize: 11 }}
                  dx={-4}
                  width={36}
                  ticks={ticks}
                  tickFormatter={(v) => String(v)}
                />
                <Tooltip content={<CustomTooltip />} />
                <Area
                  type="monotone"
                  dataKey="clicks"
                  stroke="#2563eb"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#dashClicks)"
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 0, fill: "#2563eb" }}
                />
              </AreaChart>
            </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Recent activity */}
        <div className={styles.activityCard}>
          <div className={styles.activityHeader}>
            <h2 className={styles.activityTitle}>Recent activity</h2>
            <p className={styles.activitySub}>Updates from your workspace</p>
          </div>
          <div className={styles.activityList}>
            {recentActivities.length > 0 ? (
              recentActivities.map((item) => (
                <div key={item.id} className={styles.activityItem}>
                  <div className={styles.activityIcon}>
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="10" />
                      <polyline points="12 6 12 12 16 14" />
                    </svg>
                  </div>
                  <div className={styles.activityText}>
                    <p className={styles.activityMsg}>{item.text}</p>
                    <p className={styles.activityTime}>{item.time}</p>
                  </div>
                </div>
              ))
            ) : (
              <p
                style={{
                  fontSize: "0.85rem",
                  color: "var(--muted)",
                  margin: "1rem 0",
                }}
              >
                No recent activity yet. Create your first short link above!
              </p>
            )}
          </div>
        </div>
      </div>

      {/* ── Top performing links ── */}
      <div className={styles.topLinksCard}>
        <div className={styles.topLinksHeader}>
          <div>
            <h2 className={styles.topLinksTitle}>Top performing links</h2>
            <p className={styles.topLinksSub}>
              Your strongest links by total click count
            </p>
          </div>
          <Link href="/links" className={styles.viewAllLink}>
            View all links
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="5" y1="12" x2="19" y2="12" />
              <polyline points="12 5 19 12 12 19" />
            </svg>
          </Link>
        </div>
        {topLinks.length > 0 ? (
          <div className={styles.tableResponsive}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.th}>Short Link</th>
                  <th className={styles.th}>Destination</th>
                  <th className={styles.th}>Clicks</th>
                  <th className={styles.th}>Created</th>
                  <th className={styles.th}>Status</th>
                  <th className={`${styles.th} ${styles.thActions}`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {topLinks.map((link) => (
                  <tr
                    key={link.id}
                    className={`${styles.tr} ${styles.trClickable}`}
                    onClick={() => handleOpenDetail(link.id)}
                    tabIndex={0}
                    role="button"
                    aria-label={`View details for ${link.shortCode}`}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleOpenDetail(link.id);
                      }
                    }}
                  >
                    <td className={styles.td}>
                      <div className={styles.shortUrlWrapper}>
                        <button
                          type="button"
                          className={styles.shortUrlBtn}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenDetail(link.id);
                          }}
                          title={`View details for ${link.shortUrl}`}
                          aria-label={`View details for ${link.shortUrl}`}
                        >
                          {link.shortUrl}
                        </button>
                      </div>
                    </td>
                    <td className={styles.td}>
                      <span
                        className={styles.destination}
                        title={link.originalUrl}
                      >
                        {link.originalUrl}
                      </span>
                    </td>
                    <td className={styles.td}>
                      <span className={styles.boldCell}>
                        {link.clicks.toLocaleString()}
                      </span>
                    </td>
                    <td className={styles.td}>
                      <span className={styles.mutedCell}>
                        {formatRelativeTime(link.createdAt)}
                      </span>
                    </td>
                    <td className={styles.td}>
                      <span className={`${styles.badge} ${styles.badgeActive}`}>
                        <span className={styles.badgeDot} />
                        Active
                      </span>
                    </td>
                    <td className={`${styles.td} ${styles.actionCell}`}>
                      <div
                        className={styles.actionRow}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className={styles.viewDetailsBtn}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenDetail(link.id);
                          }}
                          aria-label={`View details for ${link.shortCode}`}
                        >
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                          <span>View Details</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={{ padding: "2rem", textAlign: "center", color: "var(--muted)" }}>
            <p style={{ margin: "0 0 1rem" }}>You haven&apos;t created any links yet.</p>
            <Link href="/links/create" className={styles.createBtn}>
              Create your first link
            </Link>
          </div>
        )}
      </div>

      {/* Centered Reusable Link Details Modal */}
      <LinkDetailModal
        isOpen={Boolean(detailUrlId)}
        urlId={detailUrlId}
        onClose={handleCloseDetail}
      />
    </div>
  );
}
