const billingRepository = require("./billing.repository");
const {
  PLANS,
  SUBSCRIPTION_STATUSES,
  TRIAL_DURATION_DAYS,
  getPlanConfig,
  getAllPlans,
  isDevSubscriptionActivationEnabled,
} = require("./billing.config");
const {
  activateDevSubscriptionSchema,
  cancelSubscriptionSchema,
  subscriptionHistoryQuerySchema,
} = require("./billing.validation");

const createHttpError = (message, statusCode = 400, details = undefined) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (details !== undefined) {
    error.details = details;
  }
  return error;
};

const getUtcMonthWindow = (now = new Date()) => {
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0)
  );
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0)
  );
  return { start, end };
};

/**
 * Pure evaluation of a Subscription record against the current timestamp.
 * Keeps entitlement rules separate from database state synchronization.
 */
const evaluateSubscriptionAccess = (subscription, now = new Date()) => {
  if (!subscription) {
    return {
      hasPaidAccess: false,
      effectivePlan: PLANS.FREE,
      effectiveStatus: SUBSCRIPTION_STATUSES.FREE,
      needsStatusSync: false,
      nextStatus: null,
      endedAt: null,
    };
  }

  if (subscription.status === SUBSCRIPTION_STATUSES.TRIALING) {
    const effectiveEnd = subscription.trialEnd || subscription.currentPeriodEnd;
    if (effectiveEnd && now >= new Date(effectiveEnd)) {
      const nextStatus = subscription.cancelAtPeriodEnd
        ? SUBSCRIPTION_STATUSES.CANCELED
        : SUBSCRIPTION_STATUSES.EXPIRED;
      return {
        hasPaidAccess: false,
        effectivePlan: PLANS.FREE,
        effectiveStatus: nextStatus,
        needsStatusSync: true,
        nextStatus,
        endedAt: new Date(effectiveEnd),
      };
    }

    return {
      hasPaidAccess: true,
      effectivePlan: subscription.plan,
      effectiveStatus: SUBSCRIPTION_STATUSES.TRIALING,
      needsStatusSync: false,
      nextStatus: null,
      endedAt: null,
    };
  }

  if (subscription.status === SUBSCRIPTION_STATUSES.ACTIVE) {
    const effectiveEnd = subscription.currentPeriodEnd;
    if (effectiveEnd && now >= new Date(effectiveEnd)) {
      const nextStatus = subscription.cancelAtPeriodEnd
        ? SUBSCRIPTION_STATUSES.CANCELED
        : SUBSCRIPTION_STATUSES.EXPIRED;
      return {
        hasPaidAccess: false,
        effectivePlan: PLANS.FREE,
        effectiveStatus: nextStatus,
        needsStatusSync: true,
        nextStatus,
        endedAt: new Date(effectiveEnd),
      };
    }

    return {
      hasPaidAccess: true,
      effectivePlan: subscription.plan,
      effectiveStatus: SUBSCRIPTION_STATUSES.ACTIVE,
      needsStatusSync: false,
      nextStatus: null,
      endedAt: null,
    };
  }

  // PAST_DUE, CANCELED, INCOMPLETE, EXPIRED do not grant paid entitlements.
  return {
    hasPaidAccess: false,
    effectivePlan: PLANS.FREE,
    effectiveStatus: subscription.status,
    needsStatusSync: false,
    nextStatus: null,
    endedAt: subscription.endedAt || null,
  };
};

/**
 * Resolves the authenticated user's effective subscription and plan config,
 * lazily synchronizing expired TRIALING/ACTIVE database records.
 */
const resolveEffectiveSubscription = async (userId, now = new Date()) => {
  if (!userId) {
    throw createHttpError("Authentication required", 401);
  }

  let candidate =
    await billingRepository.findActiveOrTrialingSubscriptionByUserId(userId);
  if (!candidate) {
    candidate = await billingRepository.findLatestSubscriptionByUserId(userId);
  }

  const evaluation = evaluateSubscriptionAccess(candidate, now);

  if (candidate && evaluation.needsStatusSync) {
    candidate = await billingRepository.updateSubscriptionById(candidate.id, {
      status: evaluation.nextStatus,
      endedAt: evaluation.endedAt,
    });
  }

  const planConfig = getPlanConfig(evaluation.effectivePlan);

  return {
    subscription: candidate,
    effectivePlan: evaluation.effectivePlan,
    effectiveStatus: evaluation.effectiveStatus,
    hasPaidAccess: evaluation.hasPaidAccess,
    planConfig,
  };
};

const getPlans = () => {
  return getAllPlans().map((plan) => ({
    id: plan.id,
    name: plan.name,
    description: plan.description,
    pricing: plan.pricing,
    billingIntervals:
      plan.id === PLANS.FREE ? [] : ["MONTHLY", "ANNUAL"],
    trial: plan.trial,
    limits: plan.limits,
    features: plan.features,
  }));
};

const getCurrentSubscription = async (userId) => {
  const { subscription, effectiveStatus, hasPaidAccess, planConfig } =
    await resolveEffectiveSubscription(userId);

  if (hasPaidAccess && subscription) {
    return {
      id: subscription.id,
      plan: subscription.plan,
      planName: planConfig.name,
      billingInterval: subscription.billingInterval,
      status: subscription.status,
      hasPaidAccess: true,
      isTrialing: subscription.status === SUBSCRIPTION_STATUSES.TRIALING,
      trialStart: subscription.trialStart,
      trialEnd: subscription.trialEnd,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd: subscription.currentPeriodEnd,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      canceledAt: subscription.canceledAt,
      endedAt: subscription.endedAt,
      isDevelopmentOnly: subscription.isDevelopmentOnly,
    };
  }

  const freeConfig = getPlanConfig(PLANS.FREE);

  return {
    id: null,
    plan: PLANS.FREE,
    planName: freeConfig.name,
    billingInterval: null,
    status: SUBSCRIPTION_STATUSES.FREE,
    hasPaidAccess: false,
    isTrialing: false,
    trialStart: null,
    trialEnd: null,
    currentPeriodStart: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    canceledAt: null,
    endedAt: null,
    isDevelopmentOnly: false,
    lastSubscription: subscription
      ? {
          id: subscription.id,
          plan: subscription.plan,
          billingInterval: subscription.billingInterval,
          status: effectiveStatus,
          canceledAt: subscription.canceledAt,
          endedAt: subscription.endedAt,
          currentPeriodEnd: subscription.currentPeriodEnd,
        }
      : null,
  };
};

const getSubscriptionHistory = async (userId, query = {}) => {
  if (!userId) {
    throw createHttpError("Authentication required", 401);
  }

  const parsedQuery = subscriptionHistoryQuerySchema.safeParse(query);
  if (!parsedQuery.success) {
    throw createHttpError(
      "Invalid pagination parameters",
      400,
      parsedQuery.error.issues
    );
  }

  // Ensure any elapsed active/trialing subscription is synced before listing history.
  await resolveEffectiveSubscription(userId);

  const { page, limit } = parsedQuery.data;
  const skip = (page - 1) * limit;

  const [subscriptions, totalItems] = await Promise.all([
    billingRepository.findSubscriptionHistoryPaginated(userId, skip, limit),
    billingRepository.countSubscriptionsByUserId(userId),
  ]);

  return {
    subscriptions,
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
    },
  };
};

const activateDevSubscription = async (userId, payload) => {
  if (!userId) {
    throw createHttpError("Authentication required", 401);
  }

  if (!isDevSubscriptionActivationEnabled()) {
    throw createHttpError(
      "Development-only subscription activation is disabled in production",
      403
    );
  }

  const parsed = activateDevSubscriptionSchema.safeParse(payload);
  if (!parsed.success) {
    throw createHttpError(
      "Invalid subscription activation payload",
      400,
      parsed.error.issues
    );
  }

  const user = await billingRepository.findUserById(userId);
  if (!user) {
    throw createHttpError("User not found", 404);
  }

  const { hasPaidAccess } = await resolveEffectiveSubscription(userId);
  if (hasPaidAccess) {
    throw createHttpError(
      "User already has an active or trialing subscription",
      409
    );
  }

  const now = new Date();
  const trialEnd = new Date(
    now.getTime() + TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000
  );

  const subscription = await billingRepository.createSubscription({
    userId,
    plan: parsed.data.plan,
    billingInterval: parsed.data.billingInterval,
    status: SUBSCRIPTION_STATUSES.TRIALING,
    trialStart: now,
    trialEnd,
    currentPeriodStart: now,
    currentPeriodEnd: trialEnd,
    cancelAtPeriodEnd: false,
    isDevelopmentOnly: true,
  });

  return {
    subscription,
    mode: "development-only",
    notice:
      "Trial subscription activated in development mode without payment verification.",
  };
};

const cancelSubscription = async (userId, payload = {}) => {
  if (!userId) {
    throw createHttpError("Authentication required", 401);
  }

  const parsed = cancelSubscriptionSchema.safeParse(payload || {});
  if (!parsed.success) {
    throw createHttpError(
      "Invalid cancellation payload",
      400,
      parsed.error.issues
    );
  }

  const { subscription, hasPaidAccess } =
    await resolveEffectiveSubscription(userId);

  if (!hasPaidAccess || !subscription) {
    throw createHttpError(
      "No active or trialing subscription found to cancel",
      404
    );
  }

  const now = new Date();

  if (parsed.data.immediate) {
    const updated = await billingRepository.updateSubscriptionById(
      subscription.id,
      {
        status: SUBSCRIPTION_STATUSES.CANCELED,
        cancelAtPeriodEnd: false,
        canceledAt: subscription.canceledAt || now,
        endedAt: now,
      }
    );

    return {
      subscription: updated,
      cancellationType: "immediate",
    };
  }

  if (subscription.cancelAtPeriodEnd) {
    throw createHttpError(
      "Subscription is already scheduled for cancellation at the end of the current period",
      409
    );
  }

  const updated = await billingRepository.updateSubscriptionById(
    subscription.id,
    {
      cancelAtPeriodEnd: true,
      canceledAt: now,
    }
  );

  return {
    subscription: updated,
    cancellationType: "period_end",
  };
};

const getEntitlements = async (userId) => {
  const { effectivePlan, effectiveStatus, hasPaidAccess, subscription, planConfig } =
    await resolveEffectiveSubscription(userId);

  return {
    plan: effectivePlan,
    status: hasPaidAccess ? effectiveStatus : SUBSCRIPTION_STATUSES.FREE,
    billingInterval:
      hasPaidAccess && subscription ? subscription.billingInterval : null,
    features: { ...planConfig.features },
    limits: {
      maxUrls: planConfig.limits.maxUrls,
      monthlyClicks: planConfig.limits.monthlyClicks,
    },
  };
};

const getUsage = async (userId) => {
  if (!userId) {
    throw createHttpError("Authentication required", 401);
  }

  const now = new Date();
  const { start, end } = getUtcMonthWindow(now);

  const [entitlements, urlIds] = await Promise.all([
    getEntitlements(userId),
    billingRepository.getUserUrlIds(userId),
  ]);

  const monthlyClicksUsed = await billingRepository.countMonthlyClicksByUrlIds(
    urlIds,
    start,
    end
  );

  const urlsUsed = urlIds.length;
  const maxUrls = entitlements.limits.maxUrls;
  const maxMonthlyClicks = entitlements.limits.monthlyClicks;

  return {
    plan: entitlements.plan,
    status: entitlements.status,
    period: {
      start,
      end,
    },
    urls: {
      used: urlsUsed,
      limit: maxUrls,
      remaining: maxUrls === null ? null : Math.max(0, maxUrls - urlsUsed),
    },
    monthlyClicks: {
      used: monthlyClicksUsed,
      limit: maxMonthlyClicks,
      remaining:
        maxMonthlyClicks === null
          ? null
          : Math.max(0, maxMonthlyClicks - monthlyClicksUsed),
    },
  };
};

const assertCanCreateUrl = async (userId) => {
  const [entitlements, urlIds] = await Promise.all([
    getEntitlements(userId),
    billingRepository.getUserUrlIds(userId),
  ]);

  const maxUrls = entitlements.limits.maxUrls;
  if (maxUrls !== null && urlIds.length >= maxUrls) {
    const planConfig = getPlanConfig(entitlements.plan);
    throw createHttpError(
      `URL limit reached for the ${planConfig.name} plan (${maxUrls} URLs max). Upgrade your plan to create more URLs.`,
      403
    );
  }

  return entitlements;
};

const assertFeatureAccess = async (userId, featureKey) => {
  const entitlements = await getEntitlements(userId);

  if (!entitlements.features[featureKey]) {
    const planConfig = getPlanConfig(entitlements.plan);
    throw createHttpError(
      `Your current ${planConfig.name} plan does not include access to ${featureKey}. Upgrade your plan to unlock this feature.`,
      403
    );
  }

  return entitlements;
};

const assertWithinMonthlyClickLimit = async (userId) => {
  const entitlements = await getEntitlements(userId);
  const maxMonthlyClicks = entitlements.limits.monthlyClicks;

  if (maxMonthlyClicks === null) {
    return entitlements;
  }

  const { start, end } = getUtcMonthWindow();
  const urlIds = await billingRepository.getUserUrlIds(userId);
  const monthlyClicksUsed = await billingRepository.countMonthlyClicksByUrlIds(
    urlIds,
    start,
    end
  );

  if (monthlyClicksUsed >= maxMonthlyClicks) {
    const planConfig = getPlanConfig(entitlements.plan);
    throw createHttpError(
      `Monthly click limit reached for the ${planConfig.name} plan (${maxMonthlyClicks} clicks/month).`,
      403
    );
  }

  return entitlements;
};

module.exports = {
  evaluateSubscriptionAccess,
  resolveEffectiveSubscription,
  getPlans,
  getCurrentSubscription,
  getSubscriptionHistory,
  activateDevSubscription,
  cancelSubscription,
  getEntitlements,
  getUsage,
  assertCanCreateUrl,
  assertFeatureAccess,
  assertWithinMonthlyClickLimit,
};
