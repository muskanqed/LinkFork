const PLANS = Object.freeze({
  FREE: "FREE",
  PRO: "PRO",
  BUSINESS: "BUSINESS",
});

const PAID_PLANS = Object.freeze([PLANS.PRO, PLANS.BUSINESS]);

const BILLING_INTERVALS = Object.freeze({
  MONTHLY: "MONTHLY",
  ANNUAL: "ANNUAL",
});

const SUBSCRIPTION_STATUSES = Object.freeze({
  FREE: "FREE",
  TRIALING: "TRIALING",
  ACTIVE: "ACTIVE",
  PAST_DUE: "PAST_DUE",
  UNPAID: "UNPAID",
  PAUSED: "PAUSED",
  CANCELED: "CANCELED",
  INCOMPLETE: "INCOMPLETE",
  EXPIRED: "EXPIRED",
});

const BILLING_ERROR_CODES = Object.freeze({
  PLAN_LIMIT_REACHED: "PLAN_LIMIT_REACHED",
  FEATURE_NOT_INCLUDED: "FEATURE_NOT_INCLUDED",
  SUBSCRIPTION_INACTIVE: "SUBSCRIPTION_INACTIVE",
  SUBSCRIPTION_CONFLICT: "SUBSCRIPTION_CONFLICT",
  SUBSCRIPTION_NOT_FOUND: "SUBSCRIPTION_NOT_FOUND",
  STRIPE_NOT_CONFIGURED: "STRIPE_NOT_CONFIGURED",
  STRIPE_WEBHOOK_NOT_CONFIGURED: "STRIPE_WEBHOOK_NOT_CONFIGURED",
  INVALID_WEBHOOK_SIGNATURE: "INVALID_WEBHOOK_SIGNATURE",
  PRICE_NOT_CONFIGURED: "PRICE_NOT_CONFIGURED",
  CHECKOUT_FAILED: "CHECKOUT_FAILED",
  REACTIVATION_NOT_SUPPORTED: "REACTIVATION_NOT_SUPPORTED",
  DEV_BILLING_DISABLED: "DEV_BILLING_DISABLED",
});

const ENTITLED_PAID_STATUSES = Object.freeze([
  SUBSCRIPTION_STATUSES.TRIALING,
  SUBSCRIPTION_STATUSES.ACTIVE,
]);

const BILLING_EVENT_STATUSES = Object.freeze({
  PENDING: "PENDING",
  PROCESSED: "PROCESSED",
  FAILED: "FAILED",
  IGNORED: "IGNORED",
});

const parsePositiveNumber = (rawValue, fallback) => {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return fallback;
  }
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return parsed;
};

const parseLimit = (rawValue, fallback) => {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return fallback;
  }
  if (String(rawValue).trim().toLowerCase() === "unlimited") {
    return null;
  }
  const parsed = Number(rawValue);
  if (!Number.isInteger(parsed) || parsed < 0) {
    return fallback;
  }
  return parsed;
};

const TRIAL_DURATION_DAYS = Math.max(
  1,
  Math.floor(parsePositiveNumber(process.env.BILLING_TRIAL_DAYS, 7))
);

/**
 * Centralized plan catalog.
 *
 * NOTE: Pricing and usage limits for paid and free tiers are configurable via
 * environment variables. Default numeric values below are placeholders until
 * final product pricing and Stripe Price IDs are configured.
 */
const PLAN_CONFIG = Object.freeze({
  [PLANS.FREE]: Object.freeze({
    id: PLANS.FREE,
    name: "Free",
    description: "Basic URL management and analytics for personal use.",
    pricing: Object.freeze({
      currency: "USD",
      monthly: 0,
      annual: 0,
      isPlaceholder: false,
    }),
    trial: Object.freeze({
      eligible: false,
      durationDays: 0,
    }),
    limits: Object.freeze({
      maxUrls: parseLimit(process.env.BILLING_FREE_MAX_URLS, 100),
      monthlyClicks: parseLimit(process.env.BILLING_FREE_MONTHLY_CLICKS, 5000),
      isPlaceholder: true,
    }),
    features: Object.freeze({
      basicUrlManagement: true,
      basicAnalytics: true,
      geographicAnalytics: false,
      advancedAnalytics: false,
      customDomains: false,
      apiAccess: false,
      prioritySupport: false,
    }),
  }),

  [PLANS.PRO]: Object.freeze({
    id: PLANS.PRO,
    name: "Pro",
    description: "Advanced analytics, geographic insights, and higher limits.",
    pricing: Object.freeze({
      currency: "USD",
      monthly: parsePositiveNumber(process.env.BILLING_PRO_MONTHLY_PRICE, 12),
      annual: parsePositiveNumber(process.env.BILLING_PRO_ANNUAL_PRICE, 120),
      isPlaceholder: true,
    }),
    trial: Object.freeze({
      eligible: true,
      durationDays: TRIAL_DURATION_DAYS,
    }),
    limits: Object.freeze({
      maxUrls: parseLimit(process.env.BILLING_PRO_MAX_URLS, 1000),
      monthlyClicks: parseLimit(process.env.BILLING_PRO_MONTHLY_CLICKS, 50000),
      isPlaceholder: true,
    }),
    features: Object.freeze({
      basicUrlManagement: true,
      basicAnalytics: true,
      geographicAnalytics: true,
      advancedAnalytics: true,
      customDomains: false,
      apiAccess: false,
      prioritySupport: true,
    }),
  }),

  [PLANS.BUSINESS]: Object.freeze({
    id: PLANS.BUSINESS,
    name: "Business",
    description: "High-volume limits, advanced analytics, and business features.",
    pricing: Object.freeze({
      currency: "USD",
      monthly: parsePositiveNumber(process.env.BILLING_BUSINESS_MONTHLY_PRICE, 39),
      annual: parsePositiveNumber(process.env.BILLING_BUSINESS_ANNUAL_PRICE, 390),
      isPlaceholder: true,
    }),
    trial: Object.freeze({
      eligible: true,
      durationDays: TRIAL_DURATION_DAYS,
    }),
    limits: Object.freeze({
      maxUrls: parseLimit(process.env.BILLING_BUSINESS_MAX_URLS, 10000),
      monthlyClicks: parseLimit(process.env.BILLING_BUSINESS_MONTHLY_CLICKS, 500000),
      isPlaceholder: true,
    }),
    features: Object.freeze({
      basicUrlManagement: true,
      basicAnalytics: true,
      geographicAnalytics: true,
      advancedAnalytics: true,
      customDomains: true,
      apiAccess: true,
      prioritySupport: true,
    }),
  }),
});

const getPlanConfig = (planId) => {
  return PLAN_CONFIG[planId] || PLAN_CONFIG[PLANS.FREE];
};

const getAllPlans = () => {
  return [
    PLAN_CONFIG[PLANS.FREE],
    PLAN_CONFIG[PLANS.PRO],
    PLAN_CONFIG[PLANS.BUSINESS],
  ];
};

const getPlanOrder = () => [PLANS.FREE, PLANS.PRO, PLANS.BUSINESS];

const getRequiredPlanForFeature = (featureKey) => {
  for (const planId of getPlanOrder()) {
    if (PLAN_CONFIG[planId].features[featureKey]) {
      return planId;
    }
  }
  return null;
};

const getNextPlanForLimit = (currentPlan, limitKey) => {
  const order = getPlanOrder();
  const currentIndex = order.indexOf(currentPlan);
  const currentLimit = getPlanConfig(currentPlan).limits[limitKey];

  if (currentLimit === null) {
    return null;
  }

  for (let i = Math.max(0, currentIndex + 1); i < order.length; i++) {
    const candidateId = order[i];
    const candidateLimit = PLAN_CONFIG[candidateId].limits[limitKey];
    if (candidateLimit === null || candidateLimit > currentLimit) {
      return candidateId;
    }
  }

  return null;
};

/**
 * Guard for the legacy pre-Stripe development-only subscription activation endpoint.
 * Always disabled in production and disabled by default in all other environments
 * unless ALLOW_DEV_BILLING=true is explicitly set.
 */
const isDevSubscriptionActivationEnabled = () => {
  const nodeEnv = (process.env.NODE_ENV || "development").toLowerCase();
  if (nodeEnv === "production") {
    return false;
  }
  return process.env.ALLOW_DEV_BILLING === "true";
};

module.exports = {
  PLANS,
  PAID_PLANS,
  BILLING_INTERVALS,
  SUBSCRIPTION_STATUSES,
  ENTITLED_PAID_STATUSES,
  BILLING_EVENT_STATUSES,
  BILLING_ERROR_CODES,
  TRIAL_DURATION_DAYS,
  PLAN_CONFIG,
  getPlanConfig,
  getAllPlans,
  getRequiredPlanForFeature,
  getNextPlanForLimit,
  isDevSubscriptionActivationEnabled,
};
