import { apiRequest } from "./api";
import type { ApiResponse, PaginationMeta } from "./urls-api";

export type PlanId = "FREE" | "PRO" | "BUSINESS";
export type PaidPlanId = "PRO" | "BUSINESS";
export type BillingInterval = "MONTHLY" | "ANNUAL";
export type SubscriptionStatus =
  | "FREE"
  | "TRIALING"
  | "ACTIVE"
  | "PAST_DUE"
  | "UNPAID"
  | "PAUSED"
  | "CANCELED"
  | "INCOMPLETE"
  | "EXPIRED";

export interface PlanPricing {
  currency: string;
  monthly: number;
  annual: number;
  isPlaceholder: boolean;
}

export interface PlanLimits {
  maxUrls: number | null;
  monthlyClicks: number | null;
  isPlaceholder?: boolean;
}

export interface PlanFeatures {
  basicUrlManagement: boolean;
  basicAnalytics: boolean;
  geographicAnalytics: boolean;
  advancedAnalytics: boolean;
  customDomains: boolean;
  apiAccess: boolean;
  prioritySupport: boolean;
}

export interface BillingPlan {
  id: PlanId;
  name: string;
  description: string;
  pricing: PlanPricing;
  billingIntervals: BillingInterval[];
  checkoutAvailable: {
    MONTHLY: boolean;
    ANNUAL: boolean;
  };
  trial: {
    eligible: boolean;
    durationDays: number;
  };
  limits: PlanLimits;
  features: PlanFeatures;
}

export interface LastSubscriptionSummary {
  id: string;
  plan: PaidPlanId;
  billingInterval: BillingInterval;
  status: SubscriptionStatus;
  canceledAt: string | null;
  endedAt: string | null;
  currentPeriodEnd: string;
}

export interface CurrentSubscription {
  id: string | null;
  plan: PlanId;
  planName: string;
  billingInterval: BillingInterval | null;
  status: SubscriptionStatus;
  hasPaidAccess: boolean;
  isTrialing: boolean;
  trialStart: string | null;
  trialEnd: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  endedAt: string | null;
  provider: string | null;
  hasStripeSubscription: boolean;
  canReactivate: boolean;
  isDevelopmentOnly: boolean;
  lastSubscription?: LastSubscriptionSummary | null;
}

export interface SubscriptionHistoryItem {
  id: string;
  userId: string;
  plan: PaidPlanId;
  billingInterval: BillingInterval;
  status: SubscriptionStatus;
  trialStart: string | null;
  trialEnd: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  endedAt: string | null;
  isDevelopmentOnly: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionHistoryData {
  subscriptions: SubscriptionHistoryItem[];
  pagination: PaginationMeta;
}

export interface UsageMetric {
  used: number;
  limit: number | null;
  remaining: number | null;
  unlimited: boolean;
}

export interface BillingUsage {
  plan: PlanId;
  status: SubscriptionStatus;
  period: {
    start: string;
    end: string;
  };
  urls: UsageMetric;
  monthlyClicks: UsageMetric;
}

export interface BillingEntitlements {
  plan: PlanId;
  status: SubscriptionStatus;
  hasPaidAccess: boolean;
  billingInterval: BillingInterval | null;
  features: PlanFeatures;
  limits: {
    maxUrls: number | null;
    monthlyClicks: number | null;
  };
  unlimited: {
    maxUrls: boolean;
    monthlyClicks: boolean;
  };
}

export interface CreateCheckoutPayload {
  plan: PaidPlanId;
  billingInterval: BillingInterval;
}

export interface CheckoutSessionData {
  sessionId: string;
  checkoutUrl: string;
  plan: PaidPlanId;
  billingInterval: BillingInterval;
}

export interface CancelSubscriptionPayload {
  immediate?: boolean;
}

export interface CancelSubscriptionData {
  subscription: SubscriptionHistoryItem;
  cancellationType: "immediate" | "period_end";
}

export interface ReactivateSubscriptionData {
  subscription: SubscriptionHistoryItem;
}

export const billingApi = {
  getPlans: async (): Promise<BillingPlan[]> => {
    const response = await apiRequest<ApiResponse<BillingPlan[]>>(
      "/billing/plans",
      { method: "GET" }
    );
    return response.data;
  },

  getSubscription: async (): Promise<CurrentSubscription> => {
    const response = await apiRequest<ApiResponse<CurrentSubscription>>(
      "/billing/subscription",
      { method: "GET" }
    );
    return response.data;
  },

  getSubscriptionHistory: async (
    page: number = 1,
    limit: number = 10
  ): Promise<SubscriptionHistoryData> => {
    const query = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    const response = await apiRequest<ApiResponse<SubscriptionHistoryData>>(
      `/billing/subscription/history?${query.toString()}`,
      { method: "GET" }
    );
    return response.data;
  },

  createCheckoutSession: async (
    payload: CreateCheckoutPayload
  ): Promise<CheckoutSessionData> => {
    const response = await apiRequest<ApiResponse<CheckoutSessionData>>(
      "/billing/checkout",
      {
        method: "POST",
        body: JSON.stringify({
          plan: payload.plan,
          billingInterval: payload.billingInterval,
        }),
      }
    );
    return response.data;
  },

  cancelSubscription: async (
    payload: CancelSubscriptionPayload = { immediate: false }
  ): Promise<CancelSubscriptionData> => {
    const response = await apiRequest<ApiResponse<CancelSubscriptionData>>(
      "/billing/subscription/cancel",
      {
        method: "POST",
        body: JSON.stringify({ immediate: Boolean(payload.immediate) }),
      }
    );
    return response.data;
  },

  reactivateSubscription: async (): Promise<ReactivateSubscriptionData> => {
    const response = await apiRequest<ApiResponse<ReactivateSubscriptionData>>(
      "/billing/subscription/reactivate",
      {
        method: "POST",
      }
    );
    return response.data;
  },

  getUsage: async (): Promise<BillingUsage> => {
    const response = await apiRequest<ApiResponse<BillingUsage>>(
      "/billing/usage",
      { method: "GET" }
    );
    return response.data;
  },

  getEntitlements: async (): Promise<BillingEntitlements> => {
    const response = await apiRequest<ApiResponse<BillingEntitlements>>(
      "/billing/entitlements",
      { method: "GET" }
    );
    return response.data;
  },
};
