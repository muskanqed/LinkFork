"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardHeader, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import {
  billingKeys,
  useBillingPlans,
  useBillingUsage,
  useCancelSubscription,
  useCreateCheckoutSession,
  useCurrentSubscription,
  useReactivateSubscription,
  useSubscriptionHistory,
} from "@/hooks/useBilling";
import { analyticsKeys } from "@/hooks/useAnalytics";
import type {
  BillingInterval,
  BillingPlan,
  PaidPlanId,
  SubscriptionStatus,
  UsageMetric,
} from "@/lib/billing-api";
import { formatDate } from "@/lib/utils";
import styles from "./billing.module.css";

// ── Helpers ──────────────────────────────────────────────────────────────────

const PLAN_ICONS: Record<string, string> = {
  FREE: "🆓",
  PRO: "⚡",
  BUSINESS: "🏢",
};

function formatPrice(amount: number, currency: string = "USD"): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    }).format(amount);
  } catch {
    return `$${amount}`;
  }
}

function formatPlanFeatures(plan: BillingPlan): string[] {
  const items: string[] = [];

  if (plan.limits.maxUrls === null) {
    items.push("Unlimited shortened links");
  } else {
    items.push(`Up to ${plan.limits.maxUrls.toLocaleString()} links`);
  }

  if (plan.limits.monthlyClicks === null) {
    items.push("Unlimited clicks per month");
  } else {
    items.push(`${plan.limits.monthlyClicks.toLocaleString()} clicks per month`);
  }

  if (plan.features.basicAnalytics) items.push("Basic click count analytics");
  if (plan.features.geographicAnalytics) items.push("Geographic analytics");
  if (plan.features.advancedAnalytics) items.push("Advanced analytics (when enabled)");
  if (plan.features.customDomains) items.push("Custom domains");
  if (plan.features.apiAccess) items.push("API access");
  if (plan.features.prioritySupport) items.push("Priority support");

  return items;
}

function getStatusBadgeClass(status: SubscriptionStatus): string {
  switch (status) {
    case "ACTIVE":
    case "TRIALING":
      return styles.badgeSuccess || "";
    case "PAST_DUE":
    case "INCOMPLETE":
    case "PAUSED":
      return styles.badgeWarning || "";
    case "CANCELED":
    case "UNPAID":
    case "EXPIRED":
      return styles.badgeError || "";
    default:
      return styles.badgeDefault || "";
  }
}

function getUsagePercent(metric?: UsageMetric): number {
  if (!metric || metric.unlimited || metric.limit === null || metric.limit <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((metric.used / metric.limit) * 100));
}

function formatUsageLabel(metric?: UsageMetric): string {
  if (!metric) return "—";
  if (metric.unlimited || metric.limit === null) {
    return `${metric.used.toLocaleString()} / Unlimited`;
  }
  return `${metric.used.toLocaleString()} / ${metric.limit.toLocaleString()}`;
}

// ── Icons ────────────────────────────────────────────────────────────────────

function CheckIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function SparkIcon() {
  return (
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
      <path d="M12 2l2.4 7.4h7.6l-6.2 4.5 2.4 7.3L12 17l-6.2 4.2 2.4-7.3L2 9.4h7.6z" />
    </svg>
  );
}

// ── Billing Content ──────────────────────────────────────────────────────────

function BillingPageContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const checkoutState = searchParams.get("checkout");

  const [interval, setInterval] = useState<BillingInterval>("MONTHLY");
  const [historyPage, setHistoryPage] = useState(1);
  const [actionMessage, setActionMessage] = useState<{
    type: "success" | "info" | "error";
    text: string;
  } | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const plansQuery = useBillingPlans();
  const subscriptionQuery = useCurrentSubscription();
  const usageQuery = useBillingUsage();
  const historyQuery = useSubscriptionHistory(historyPage, 10);

  const checkoutMutation = useCreateCheckoutSession();
  const cancelMutation = useCancelSubscription();
  const reactivateMutation = useReactivateSubscription();

  // Refresh real subscription status from backend on return from Stripe Checkout.
  // Never assume payment succeeded based solely on ?checkout=success.
  useEffect(() => {
    if (!checkoutState) return;

    queryClient.invalidateQueries({ queryKey: billingKeys.all });
    queryClient.invalidateQueries({ queryKey: analyticsKeys.all });

    if (checkoutState === "canceled") {
      setActionMessage({
        type: "info",
        text: "Checkout was canceled. Your current subscription has not changed.",
      });
    }
  }, [checkoutState, queryClient]);

  const subscription = subscriptionQuery.data;
  const usage = usageQuery.data;
  const plans = plansQuery.data ?? [];

  const checkoutBanner = useMemo(() => {
    if (checkoutState !== "success") return null;
    if (subscriptionQuery.isFetching || subscriptionQuery.isLoading) {
      return {
        type: "info" as const,
        text: "Checking your latest subscription status with the server…",
      };
    }
    if (subscription?.hasPaidAccess) {
      return {
        type: "success" as const,
        text: `Your ${subscription.planName} subscription (${subscription.status}) is confirmed by the backend.`,
      };
    }
    return {
      type: "info" as const,
      text: "Checkout returned, and we are still waiting for Stripe webhook confirmation. Your plan will update automatically once processed — click Refresh status to check again.",
    };
  }, [
    checkoutState,
    subscriptionQuery.isFetching,
    subscriptionQuery.isLoading,
    subscription,
  ]);

  const handleDismissCheckoutParam = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("checkout");
    params.delete("session_id");
    const q = params.toString();
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
  };

  const handleRefreshBilling = async () => {
    setActionMessage(null);
    await Promise.all([
      subscriptionQuery.refetch(),
      usageQuery.refetch(),
      historyQuery.refetch(),
      queryClient.invalidateQueries({ queryKey: billingKeys.entitlements() }),
      queryClient.invalidateQueries({ queryKey: analyticsKeys.all }),
    ]);
  };

  const handleCheckout = async (planId: PaidPlanId) => {
    setActionMessage(null);
    try {
      await checkoutMutation.mutateAsync({
        plan: planId,
        billingInterval: interval,
      });
    } catch (err: unknown) {
      setActionMessage({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to start Stripe Checkout session.",
      });
    }
  };

  const handleCancelSubscription = async () => {
    setActionMessage(null);
    try {
      const result = await cancelMutation.mutateAsync({ immediate: false });
      setConfirmCancel(false);
      setActionMessage({
        type: "success",
        text:
          result.cancellationType === "immediate"
            ? "Your subscription has been canceled."
            : "Your subscription is scheduled to cancel at the end of the current billing period.",
      });
    } catch (err: unknown) {
      setActionMessage({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to cancel subscription.",
      });
    }
  };

  const handleReactivateSubscription = async () => {
    setActionMessage(null);
    try {
      await reactivateMutation.mutateAsync();
      setActionMessage({
        type: "success",
        text: "Your subscription has been reactivated.",
      });
    } catch (err: unknown) {
      setActionMessage({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to reactivate subscription.",
      });
    }
  };

  const urlsPercent = getUsagePercent(usage?.urls);
  const clicksPercent = getUsagePercent(usage?.monthlyClicks);
  const activePlanId = subscription?.plan ?? "FREE";
  const historyRows = historyQuery.data?.subscriptions ?? [];
  const historyPagination = historyQuery.data?.pagination;

  const isBannerVisible = actionMessage || checkoutBanner;
  const activeBanner = actionMessage || checkoutBanner;

  const bannerStyle = (type: "success" | "info" | "error"): React.CSSProperties => {
    if (type === "success") {
      return {
        background: "color-mix(in srgb, #10b981 12%, transparent)",
        border: "1px solid color-mix(in srgb, #10b981 35%, transparent)",
        color: "#059669",
      };
    }
    if (type === "error") {
      return {
        background: "color-mix(in srgb, #dc2626 10%, transparent)",
        border: "1px solid color-mix(in srgb, #dc2626 35%, transparent)",
        color: "#b91c1c",
      };
    }
    return {
      background: "color-mix(in srgb, var(--primary) 10%, transparent)",
      border: "1px solid color-mix(in srgb, var(--primary) 30%, transparent)",
      color: "var(--foreground)",
    };
  };

  return (
    <div className={styles.container}>
      <div className={styles.page}>
        {/* ── Page header ── */}
        <Card variant="outlined" className={styles.pageHeaderCard}>
          <CardContent>
            <div className={styles.pageHeaderContent}>
              <div>
                <h1 className={styles.pageTitle}>Plans &amp; Billing</h1>
                <p className={styles.pageSubtitle}>
                  Manage your LinkFork subscription, track usage limits, and upgrade via Stripe Checkout.
                </p>
              </div>
              <div className={styles.billingCycle}>
                <span className={styles.billingCycleLabel}>
                  Current plan:{" "}
                  {subscriptionQuery.isLoading
                    ? "Loading…"
                    : subscription?.planName || "Free"}
                </span>
                {subscription && (
                  <span className={`${styles.badge} ${getStatusBadgeClass(subscription.status)}`}>
                    {subscription.status}
                  </span>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleRefreshBilling}
                  isLoading={subscriptionQuery.isFetching || usageQuery.isFetching}
                >
                  Refresh status
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ── Status / Action banner ── */}
        {isBannerVisible && activeBanner && (
          <div
            role={activeBanner.type === "error" ? "alert" : "status"}
            style={{
              ...bannerStyle(activeBanner.type),
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "1rem",
              padding: "0.875rem 1.25rem",
              borderRadius: "12px",
              fontSize: "0.9rem",
              fontWeight: 500,
            }}
          >
            <span>{activeBanner.text}</span>
            <button
              type="button"
              onClick={() => {
                setActionMessage(null);
                if (checkoutState) handleDismissCheckoutParam();
              }}
              aria-label="Dismiss message"
              style={{
                background: "none",
                border: "none",
                color: "inherit",
                cursor: "pointer",
                fontSize: "1.1rem",
              }}
            >
              ×
            </button>
          </div>
        )}

        {/* ── Billing Interval Toggle ── */}
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            gap: "0.5rem",
          }}
        >
          <Button
            variant={interval === "MONTHLY" ? "primary" : "outline"}
            size="sm"
            onClick={() => setInterval("MONTHLY")}
          >
            Monthly
          </Button>
          <Button
            variant={interval === "ANNUAL" ? "primary" : "outline"}
            size="sm"
            onClick={() => setInterval("ANNUAL")}
          >
            Annual
          </Button>
        </div>

        {/* ── Plans Error / Loading / Grid ── */}
        {plansQuery.isLoading && (
          <div
            style={{
              textAlign: "center",
              padding: "2rem",
              color: "var(--muted)",
            }}
          >
            Loading available plans…
          </div>
        )}

        {plansQuery.isError && !plansQuery.isLoading && (
          <Card variant="outlined">
            <CardContent>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "1rem",
                  flexWrap: "wrap",
                }}
              >
                <p className={styles.usageNote} style={{ color: "#b91c1c" }}>
                  {plansQuery.error?.message || "Failed to load billing plans."}
                </p>
                <Button variant="outline" size="sm" onClick={() => plansQuery.refetch()}>
                  Retry
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {!plansQuery.isLoading && !plansQuery.isError && plans.length > 0 && (
          <div className={styles.plansGrid}>
            {plans.map((plan) => {
              const isCurrent = activePlanId === plan.id;
              const isFeatured = plan.id === "PRO";
              const isPaid = plan.id !== "FREE";
              const priceAmount =
                interval === "ANNUAL" && isPaid
                  ? plan.pricing.annual
                  : plan.pricing.monthly;
              const priceLabel =
                interval === "ANNUAL" && isPaid ? "year" : "month";
              const checkoutAvailable = isPaid
                ? plan.checkoutAvailable[interval]
                : false;
              const hasOtherPaidSubscription =
                Boolean(subscription?.hasPaidAccess) && !isCurrent;
              const features = formatPlanFeatures(plan);

              return (
                <div
                  key={plan.id}
                  className={`${styles.planCard} ${
                    isFeatured ? styles.planCardFeatured : ""
                  } ${isCurrent ? styles.planCardCurrent : ""}`}
                >
                  <div className={styles.planHeader}>
                    <div className={styles.planIcon}>
                      {PLAN_ICONS[plan.id] || "📦"}
                    </div>
                    <div>
                      <h2 className={styles.planName}>{plan.name}</h2>
                      <p className={styles.planDesc}>{plan.description}</p>
                    </div>
                  </div>

                  {isCurrent ? (
                    <div className={styles.currentBadge}>
                      <CheckIcon />
                      <span>Current Plan</span>
                    </div>
                  ) : (
                    isFeatured && (
                      <div className={styles.featuredBadge}>
                        <SparkIcon />
                        <span>Most Popular</span>
                      </div>
                    )
                  )}

                  <div className={styles.planPrice}>
                    <span className={styles.priceAmount}>
                      {formatPrice(priceAmount, plan.pricing.currency)}
                    </span>
                    <span className={styles.pricePeriod}>/ {priceLabel}</span>
                  </div>

                  <div className={styles.featuresContainer}>
                    <ul className={styles.featureList}>
                      {features.map((feature, index) => (
                        <li key={index} className={styles.featureItem}>
                          <span className={styles.checkIcon}>
                            <CheckIcon />
                          </span>
                          <span className={styles.featureText}>{feature}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className={styles.planActions}>
                    {isCurrent ? (
                      <>
                        <Button variant="outline" fullWidth disabled>
                          {subscription?.cancelAtPeriodEnd
                            ? "Cancels at period end"
                            : "Active plan"}
                        </Button>
                        {subscription?.hasPaidAccess && subscription.canReactivate && (
                          <Button
                            variant="primary"
                            fullWidth
                            isLoading={reactivateMutation.isPending}
                            onClick={handleReactivateSubscription}
                          >
                            Reactivate Subscription
                          </Button>
                        )}
                        {subscription?.hasPaidAccess &&
                          !subscription.cancelAtPeriodEnd &&
                          !confirmCancel && (
                            <button
                              type="button"
                              className={styles.manageBtn}
                              onClick={() => setConfirmCancel(true)}
                            >
                              Cancel subscription
                            </button>
                          )}
                        {subscription?.hasPaidAccess &&
                          !subscription.cancelAtPeriodEnd &&
                          confirmCancel && (
                            <div style={{ display: "flex", gap: "0.5rem" }}>
                              <Button
                                variant="danger"
                                size="sm"
                                fullWidth
                                isLoading={cancelMutation.isPending}
                                onClick={handleCancelSubscription}
                              >
                                Confirm cancel
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                fullWidth
                                disabled={cancelMutation.isPending}
                                onClick={() => setConfirmCancel(false)}
                              >
                                Keep plan
                              </Button>
                            </div>
                          )}
                      </>
                    ) : !isPaid ? (
                      <Button variant="outline" fullWidth disabled>
                        Included by default
                      </Button>
                    ) : hasOtherPaidSubscription ? (
                      <Button variant="outline" fullWidth disabled>
                        Cancel current plan to switch
                      </Button>
                    ) : !checkoutAvailable ? (
                      <Button variant="outline" fullWidth disabled>
                        Checkout unavailable ({interval.toLowerCase()})
                      </Button>
                    ) : (
                      <Button
                        variant={isFeatured ? "primary" : "secondary"}
                        fullWidth
                        isLoading={
                          checkoutMutation.isPending &&
                          checkoutMutation.variables?.plan === plan.id
                        }
                        onClick={() => handleCheckout(plan.id as PaidPlanId)}
                      >
                        Upgrade to {plan.name}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── Two-column layout: Usage + Subscription Details ── */}
        <div className={styles.twoColumnGrid}>
          <Card variant="elevated" className={styles.usageCard}>
            <CardHeader>
              <div>
                <h2 className={styles.cardTitle}>Current Usage</h2>
                <p className={styles.cardSubtitle}>
                  {usage
                    ? `UTC billing window: ${formatDate(usage.period.start)} – ${formatDate(usage.period.end)}`
                    : "Live limits for your current plan"}
                </p>
              </div>
            </CardHeader>
            <CardContent>
              {usageQuery.isLoading ? (
                <p className={styles.usageNote}>Loading usage metrics…</p>
              ) : usageQuery.isError ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                  <p className={styles.usageNote} style={{ color: "#b91c1c" }}>
                    {usageQuery.error?.message || "Unable to load usage data."}
                  </p>
                  <div>
                    <Button variant="outline" size="sm" onClick={() => usageQuery.refetch()}>
                      Retry
                    </Button>
                  </div>
                </div>
              ) : (
                <div className={styles.usageGrid} style={{ padding: 0 }}>
                  {/* URLs */}
                  <div className={styles.usageItem}>
                    <div className={styles.usageHeader}>
                      <div className={styles.usageIcon}>🔗</div>
                      <div className={styles.usageInfo}>
                        <span className={styles.usageLabel}>Shortened URLs</span>
                        <span
                          className={`${styles.usageCount} ${
                            urlsPercent >= 90 ? styles.usageCountWarning : ""
                          }`}
                        >
                          {formatUsageLabel(usage?.urls)}
                        </span>
                      </div>
                    </div>
                    {!usage?.urls.unlimited && (
                      <div className={styles.progressContainer}>
                        <div className={styles.progressTrack}>
                          <div
                            className={`${styles.progressFill} ${
                              urlsPercent >= 90 ? styles.progressFillWarning : ""
                            }`}
                            style={{ width: `${urlsPercent}%` }}
                          />
                        </div>
                        <span className={styles.progressPercentage}>
                          {urlsPercent}%
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Monthly Clicks */}
                  <div className={styles.usageItem}>
                    <div className={styles.usageHeader}>
                      <div className={styles.usageIcon}>⚡</div>
                      <div className={styles.usageInfo}>
                        <span className={styles.usageLabel}>Monthly Clicks</span>
                        <span
                          className={`${styles.usageCount} ${
                            clicksPercent >= 90 ? styles.usageCountWarning : ""
                          }`}
                        >
                          {formatUsageLabel(usage?.monthlyClicks)}
                        </span>
                      </div>
                    </div>
                    {!usage?.monthlyClicks.unlimited && (
                      <div className={styles.progressContainer}>
                        <div className={styles.progressTrack}>
                          <div
                            className={`${styles.progressFill} ${
                              clicksPercent >= 90 ? styles.progressFillWarning : ""
                            }`}
                            style={{ width: `${clicksPercent}%` }}
                          />
                        </div>
                        <span className={styles.progressPercentage}>
                          {clicksPercent}%
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card variant="elevated" className={styles.paymentCard}>
            <CardHeader>
              <div>
                <h2 className={styles.cardTitle}>Subscription &amp; Payment</h2>
                <p className={styles.cardSubtitle}>
                  Verified subscription state from the LinkFork server
                </p>
              </div>
            </CardHeader>
            <CardContent>
              {subscriptionQuery.isLoading ? (
                <p className={styles.usageNote}>Loading subscription details…</p>
              ) : subscriptionQuery.isError ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                  <p className={styles.usageNote} style={{ color: "#b91c1c" }}>
                    {subscriptionQuery.error?.message ||
                      "Unable to load subscription details."}
                  </p>
                  <div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => subscriptionQuery.refetch()}
                    >
                      Retry
                    </Button>
                  </div>
                </div>
              ) : (
                <div className={styles.billingInfo} style={{ padding: 0 }}>
                  <div className={styles.billingItem}>
                    <span className={styles.billingLabel}>Plan</span>
                    <span className={styles.billingValue}>
                      {subscription?.planName || "Free"}
                    </span>
                  </div>
                  <div className={styles.billingItem}>
                    <span className={styles.billingLabel}>Status</span>
                    <span className={styles.billingValue}>
                      {subscription?.status || "FREE"}
                    </span>
                  </div>
                  <div className={styles.billingItem}>
                    <span className={styles.billingLabel}>Billing Interval</span>
                    <span className={styles.billingValue}>
                      {subscription?.billingInterval || "—"}
                    </span>
                  </div>
                  <div className={styles.billingItem}>
                    <span className={styles.billingLabel}>Current Period End</span>
                    <span className={styles.billingValue}>
                      {subscription?.currentPeriodEnd
                        ? formatDate(subscription.currentPeriodEnd)
                        : "—"}
                    </span>
                  </div>
                  <div className={styles.billingItem}>
                    <span className={styles.billingLabel}>Auto-renew</span>
                    <span className={styles.billingValue}>
                      {subscription?.hasPaidAccess
                        ? subscription.cancelAtPeriodEnd
                          ? "Off (cancels at period end)"
                          : "On"
                        : "—"}
                    </span>
                  </div>
                  <p className={styles.usageNote} style={{ marginTop: "0.5rem" }}>
                    Stripe Customer Portal and saved card details are not yet exposed by the backend API.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ── Subscription History ── */}
        <Card variant="elevated" className={styles.historyCard}>
          <CardHeader>
            <div>
              <h2 className={styles.cardTitle}>Subscription History</h2>
              <p className={styles.cardSubtitle}>
                Past and current subscription records for your account
              </p>
            </div>
          </CardHeader>
          <CardContent>
            {historyQuery.isLoading ? (
              <p className={styles.usageNote}>Loading subscription history…</p>
            ) : historyQuery.isError ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                <p className={styles.usageNote} style={{ color: "#b91c1c" }}>
                  {historyQuery.error?.message ||
                    "Unable to load subscription history."}
                </p>
                <div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => historyQuery.refetch()}
                  >
                    Retry
                  </Button>
                </div>
              </div>
            ) : historyRows.length === 0 ? (
              <p className={styles.usageNote}>
                No paid subscription records yet. Invoices and payment method management will be available when the backend exposes a Stripe Billing Portal endpoint.
              </p>
            ) : (
              <>
                <div className={styles.historyTable}>
                  <div className={styles.tableHeader}>
                    <div className={styles.tableCell}>Plan</div>
                    <div className={styles.tableCell}>Period</div>
                    <div className={styles.tableCell}>Interval</div>
                    <div className={styles.tableCell}>Status</div>
                    <div className={styles.tableCell}>Created</div>
                    <div className={styles.tableCell}>Renewal</div>
                  </div>
                  {historyRows.map((row) => (
                    <div key={row.id} className={styles.tableRow}>
                      <div className={styles.tableCell}>
                        <span className={styles.cellValueBold}>{row.plan}</span>
                      </div>
                      <div className={styles.tableCell}>
                        <span className={styles.cellValue}>
                          {formatDate(row.currentPeriodStart)} –{" "}
                          {formatDate(row.currentPeriodEnd)}
                        </span>
                      </div>
                      <div className={styles.tableCell}>
                        <span className={styles.cellValue}>
                          {row.billingInterval}
                        </span>
                      </div>
                      <div className={styles.tableCell}>
                        <span
                          className={`${styles.badge} ${getStatusBadgeClass(
                            row.status
                          )}`}
                        >
                          {row.status}
                        </span>
                      </div>
                      <div className={styles.tableCell}>
                        <span className={styles.cellValueMuted}>
                          {formatDate(row.createdAt)}
                        </span>
                      </div>
                      <div className={styles.tableCell}>
                        <span className={styles.cellValueMuted}>
                          {row.cancelAtPeriodEnd ? "Canceling" : "Active"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {historyPagination && historyPagination.totalPages > 1 && (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      alignItems: "center",
                      gap: "0.75rem",
                      marginTop: "1rem",
                    }}
                  >
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={historyPage <= 1}
                      onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <span className={styles.usageNote}>
                      Page {historyPagination.page} of{" "}
                      {historyPagination.totalPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={historyPage >= historyPagination.totalPages}
                      onClick={() => setHistoryPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        {/* ── FAQ section ── */}
        <div className={styles.faqSection}>
          <h2 className={styles.faqTitle}>Frequently Asked Questions</h2>
          <div className={styles.faqGrid}>
            <div className={styles.faqItem}>
              <h3 className={styles.faqQuestion}>How are plan upgrades activated?</h3>
              <p className={styles.faqAnswer}>
                Upgrades are processed securely through Stripe Checkout. Access is granted once the backend verifies the Stripe webhook event.
              </p>
            </div>
            <div className={styles.faqItem}>
              <h3 className={styles.faqQuestion}>What happens when I cancel?</h3>
              <p className={styles.faqAnswer}>
                Period-end cancellation keeps your paid features active until the end of your current billing cycle, and you can reactivate anytime before it ends.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function BillingPage() {
  return (
    <Suspense fallback={null}>
      <BillingPageContent />
    </Suspense>
  );
}
