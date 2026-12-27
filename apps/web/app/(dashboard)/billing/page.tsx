import React from "react";
import { Card, CardHeader, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import styles from "./billing.module.css";

// ── Plan Reference Data ──────────────────────────────────────────────────────

const PLANS = [
  {
    id: "free",
    name: "Free",
    description: "Basic URL management and analytics for personal use.",
    price: "$0",
    period: "month",
    features: [
      "Up to 100 links",
      "5,000 clicks per month",
      "Basic click count analytics",
      "Standard short URLs",
    ],
    popular: false,
    icon: "🆓",
  },
  {
    id: "pro",
    name: "Pro",
    description: "For creators, influencers, and growing teams.",
    price: "$12",
    period: "month",
    features: [
      "Up to 1,000 links",
      "50,000 clicks per month",
      "Geographic analytics",
      "Priority support",
    ],
    popular: true,
    icon: "⚡",
  },
  {
    id: "business",
    name: "Business",
    description: "For high-volume organizations and teams.",
    price: "$39",
    period: "month",
    features: [
      "Up to 10,000 links",
      "500,000 clicks per month",
      "Geographic & advanced analytics",
      "Custom domains & API access",
      "Priority support",
    ],
    popular: false,
    icon: "🏢",
  },
] as const;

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

// ── Page ─────────────────────────────────────────────────────────────────────

export default function BillingPage() {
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
                  Review available LinkFork plan tiers. Online subscription checkout is not yet enabled.
                </p>
              </div>
              <div className={styles.billingCycle}>
                <span className={styles.billingCycleLabel}>Billing status:</span>
                <span className={styles.billingCycleValue}>
                  Stripe checkout not yet connected
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ── Pricing cards ── */}
        <div className={styles.plansGrid}>
          {PLANS.map((plan) => (
            <div
              key={plan.id}
              className={`${styles.planCard} ${plan.popular ? styles.planCardFeatured : ""}`}
            >
              <div className={styles.planHeader}>
                <div className={styles.planIcon}>{plan.icon}</div>
                <div>
                  <h2 className={styles.planName}>{plan.name}</h2>
                  <p className={styles.planDesc}>{plan.description}</p>
                </div>
              </div>

              {plan.popular && (
                <div className={styles.featuredBadge}>
                  <SparkIcon />
                  <span>Most Popular</span>
                </div>
              )}

              <div className={styles.planPrice}>
                <span className={styles.priceAmount}>{plan.price}</span>
                <span className={styles.pricePeriod}>/ {plan.period}</span>
              </div>

              <div className={styles.featuresContainer}>
                <ul className={styles.featureList}>
                  {plan.features.map((feature, index) => (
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
                <Button variant="outline" fullWidth disabled>
                  Checkout coming soon
                </Button>
              </div>
            </div>
          ))}
        </div>

        {/* ── Two-column layout: Payment + Billing History ── */}
        <div className={styles.twoColumnGrid}>
          <Card variant="elevated">
            <CardHeader>
              <div>
                <h2 className={styles.cardTitle}>Payment Method</h2>
                <p className={styles.cardSubtitle}>
                  Manage payment methods once Stripe checkout is enabled
                </p>
              </div>
            </CardHeader>
            <CardContent>
              <div className={styles.billingInfo}>
                <p className={styles.usageNote}>
                  No payment method is on file. Payment collection will become available after Stripe integration is completed.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card variant="elevated">
            <CardHeader>
              <div>
                <h2 className={styles.cardTitle}>Billing History</h2>
                <p className={styles.cardSubtitle}>Invoices and payment receipts</p>
              </div>
            </CardHeader>
            <CardContent>
              <div className={styles.billingInfo}>
                <p className={styles.usageNote}>
                  No invoices have been issued yet. Billing history will appear here once paid subscriptions are active.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* ── FAQ section ── */}
        <div className={styles.faqSection}>
          <h2 className={styles.faqTitle}>Frequently Asked Questions</h2>
          <div className={styles.faqGrid}>
            <div className={styles.faqItem}>
              <h3 className={styles.faqQuestion}>When will paid upgrades be available?</h3>
              <p className={styles.faqAnswer}>
                Self-serve plan upgrades and payment management are pending Stripe checkout integration.
              </p>
            </div>
            <div className={styles.faqItem}>
              <h3 className={styles.faqQuestion}>Are any charges applied right now?</h3>
              <p className={styles.faqAnswer}>
                No. No payment methods are collected and no charges are processed at this stage.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
