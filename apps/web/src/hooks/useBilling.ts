"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";
import {
  billingApi,
  BillingPlan,
  CurrentSubscription,
  SubscriptionHistoryData,
  BillingUsage,
  BillingEntitlements,
  CreateCheckoutPayload,
  CheckoutSessionData,
  CancelSubscriptionPayload,
  CancelSubscriptionData,
  ReactivateSubscriptionData,
} from "@/lib/billing-api";
import { analyticsKeys } from "./useAnalytics";

export const billingKeys = {
  all: ["billing"] as const,
  plans: () => [...billingKeys.all, "plans"] as const,
  subscription: () => [...billingKeys.all, "subscription"] as const,
  history: (page: number, limit: number) =>
    [...billingKeys.all, "history", { page, limit }] as const,
  usage: () => [...billingKeys.all, "usage"] as const,
  entitlements: () => [...billingKeys.all, "entitlements"] as const,
};

const shouldRetryBillingQuery = (failureCount: number, error: unknown) => {
  if (
    error instanceof ApiError &&
    [400, 401, 403, 404, 409].includes(error.status)
  ) {
    return false;
  }
  return failureCount < 1;
};

export function useBillingPlans() {
  return useQuery<BillingPlan[], Error>({
    queryKey: billingKeys.plans(),
    queryFn: () => billingApi.getPlans(),
    staleTime: 5 * 60 * 1000,
    retry: shouldRetryBillingQuery,
  });
}

export function useCurrentSubscription() {
  return useQuery<CurrentSubscription, Error>({
    queryKey: billingKeys.subscription(),
    queryFn: () => billingApi.getSubscription(),
    staleTime: 30 * 1000,
    retry: shouldRetryBillingQuery,
  });
}

export function useSubscriptionHistory(page: number = 1, limit: number = 10) {
  return useQuery<SubscriptionHistoryData, Error>({
    queryKey: billingKeys.history(page, limit),
    queryFn: () => billingApi.getSubscriptionHistory(page, limit),
    staleTime: 30 * 1000,
    retry: shouldRetryBillingQuery,
  });
}

export function useBillingUsage() {
  return useQuery<BillingUsage, Error>({
    queryKey: billingKeys.usage(),
    queryFn: () => billingApi.getUsage(),
    staleTime: 30 * 1000,
    retry: shouldRetryBillingQuery,
  });
}

export function useBillingEntitlements() {
  return useQuery<BillingEntitlements, Error>({
    queryKey: billingKeys.entitlements(),
    queryFn: () => billingApi.getEntitlements(),
    staleTime: 30 * 1000,
    retry: shouldRetryBillingQuery,
  });
}

export function useCreateCheckoutSession() {
  return useMutation<CheckoutSessionData, Error, CreateCheckoutPayload>({
    mutationFn: (payload) => billingApi.createCheckoutSession(payload),
    onSuccess: (data) => {
      if (data?.checkoutUrl) {
        let parsed: URL;
        try {
          parsed = new URL(data.checkoutUrl);
        } catch {
          throw new Error("Received an invalid Checkout URL from the server.");
        }
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          throw new Error("Received an unsupported Checkout URL protocol.");
        }
        window.location.assign(parsed.toString());
      }
    },
  });
}

export function useCancelSubscription() {
  const queryClient = useQueryClient();

  return useMutation<
    CancelSubscriptionData,
    Error,
    CancelSubscriptionPayload | undefined
  >({
    mutationFn: (payload) => billingApi.cancelSubscription(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: billingKeys.all });
      queryClient.invalidateQueries({ queryKey: analyticsKeys.all });
    },
  });
}

export function useReactivateSubscription() {
  const queryClient = useQueryClient();

  return useMutation<ReactivateSubscriptionData, Error, void>({
    mutationFn: () => billingApi.reactivateSubscription(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: billingKeys.all });
      queryClient.invalidateQueries({ queryKey: analyticsKeys.all });
    },
  });
}
