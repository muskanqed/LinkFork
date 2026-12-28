const billingRepository = require("./billing.repository");
const stripeClient = require("./stripe.client");
const {
  getStripeConfig,
  getStripePriceId,
  resolvePlanByStripePriceId,
  isPlanIntervalCheckoutConfigured,
  getCheckoutUrls,
} = require("../../config/env");
const {
  PLANS,
  SUBSCRIPTION_STATUSES,
  BILLING_EVENT_STATUSES,
  BILLING_ERROR_CODES,
  TRIAL_DURATION_DAYS,
  getPlanConfig,
  getAllPlans,
  getRequiredPlanForFeature,
  getNextPlanForLimit,
  isDevSubscriptionActivationEnabled,
} = require("./billing.config");
const {
  createCheckoutSchema,
  activateDevSubscriptionSchema,
  cancelSubscriptionSchema,
  subscriptionHistoryQuerySchema,
} = require("./billing.validation");

const STRIPE_PROVIDER = "stripe";

const createHttpError = (
  message,
  statusCode = 400,
  codeOrOptions = undefined,
  legacyDetails = undefined
) => {
  const error = new Error(message);
  error.statusCode = statusCode;

  if (codeOrOptions && typeof codeOrOptions === "object" && !Array.isArray(codeOrOptions)) {
    if (codeOrOptions.code !== undefined) error.code = codeOrOptions.code;
    if (codeOrOptions.details !== undefined) error.details = codeOrOptions.details;
    if (codeOrOptions.meta !== undefined) error.meta = codeOrOptions.meta;
  } else if (Array.isArray(codeOrOptions)) {
    error.details = codeOrOptions;
  } else if (codeOrOptions !== undefined) {
    error.code = codeOrOptions;
    if (legacyDetails !== undefined) error.details = legacyDetails;
  }

  return error;
};

const toDateOrNull = (unixSecondsOrDate) => {
  if (unixSecondsOrDate === null || unixSecondsOrDate === undefined) {
    return null;
  }
  if (unixSecondsOrDate instanceof Date) {
    return Number.isNaN(unixSecondsOrDate.getTime()) ? null : unixSecondsOrDate;
  }
  if (typeof unixSecondsOrDate === "number" && Number.isFinite(unixSecondsOrDate)) {
    return new Date(unixSecondsOrDate * 1000);
  }
  const parsed = new Date(unixSecondsOrDate);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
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

const formatUsageMetric = (used, limit) => {
  if (limit === null) {
    return {
      used,
      limit: null,
      remaining: null,
      unlimited: true,
    };
  }
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit < 0) {
    return {
      used,
      limit: 0,
      remaining: 0,
      unlimited: false,
    };
  }
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    unlimited: false,
  };
};

/**
 * Maps Stripe Subscription statuses (API v23 / 2026-12-16.endive) to local enum.
 * Unknown statuses fail closed to INCOMPLETE so paid access is never granted unexpectedly.
 */
const mapStripeSubscriptionStatus = (stripeStatus) => {
  switch (stripeStatus) {
    case "trialing":
      return SUBSCRIPTION_STATUSES.TRIALING;
    case "active":
      return SUBSCRIPTION_STATUSES.ACTIVE;
    case "past_due":
      return SUBSCRIPTION_STATUSES.PAST_DUE;
    case "unpaid":
      return SUBSCRIPTION_STATUSES.UNPAID;
    case "paused":
      return SUBSCRIPTION_STATUSES.PAUSED;
    case "canceled":
      return SUBSCRIPTION_STATUSES.CANCELED;
    case "incomplete":
      return SUBSCRIPTION_STATUSES.INCOMPLETE;
    case "incomplete_expired":
      return SUBSCRIPTION_STATUSES.EXPIRED;
    default:
      return SUBSCRIPTION_STATUSES.INCOMPLETE;
  }
};

/**
 * Extracts period start/end from Stripe Subscription.
 * In Stripe API basil+/2026-12-16.endive, current_period_* live on items.data[0].
 * Falls back to top-level fields if an older webhook API version payload is received.
 */
const extractStripePeriodDates = (stripeSub) => {
  const firstItem = stripeSub?.items?.data?.[0];
  const periodStartRaw =
    firstItem?.current_period_start ?? stripeSub?.current_period_start ?? null;
  const periodEndRaw =
    firstItem?.current_period_end ?? stripeSub?.current_period_end ?? null;
  const createdRaw = stripeSub?.created ?? null;

  const currentPeriodStart =
    toDateOrNull(periodStartRaw) || toDateOrNull(createdRaw) || new Date();
  const currentPeriodEnd = toDateOrNull(periodEndRaw) || currentPeriodStart;

  return { currentPeriodStart, currentPeriodEnd };
};

const extractStripePriceId = (stripeSub) => {
  const price = stripeSub?.items?.data?.[0]?.price;
  if (!price) {
    return null;
  }
  return typeof price === "string" ? price : price.id || null;
};

const extractStripeCustomerId = (obj) => {
  const customer = obj?.customer;
  if (!customer) {
    return null;
  }
  return typeof customer === "string" ? customer : customer.id || null;
};

/**
 * Extracts subscription ID from Stripe Invoice.
 * In Stripe API basil+/2026-12-16.endive, this lives under parent.subscription_details.subscription.
 * Falls back to top-level invoice.subscription for older webhook API versions.
 */
const extractSubscriptionIdFromInvoice = (invoice) => {
  const parentSub = invoice?.parent?.subscription_details?.subscription;
  if (parentSub) {
    return typeof parentSub === "string" ? parentSub : parentSub.id || null;
  }
  const legacySub = invoice?.subscription;
  if (legacySub) {
    return typeof legacySub === "string" ? legacySub : legacySub.id || null;
  }
  return null;
};

const extractSubscriptionIdFromSession = (session) => {
  const sub = session?.subscription;
  if (!sub) {
    return null;
  }
  return typeof sub === "string" ? sub : sub.id || null;
};

const sanitizeEventPayloadForStorage = (event) => {
  const obj = event?.data?.object || {};
  return {
    id: event?.id || null,
    type: event?.type || null,
    created: event?.created || null,
    objectId: obj.id || null,
    customerId: extractStripeCustomerId(obj),
    subscriptionId:
      event?.type?.startsWith("customer.subscription.")
        ? obj.id || null
        : extractSubscriptionIdFromInvoice(obj) ||
          extractSubscriptionIdFromSession(obj),
    status: obj.status || obj.payment_status || null,
  };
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

  // PAST_DUE, UNPAID, PAUSED, CANCELED, INCOMPLETE, EXPIRED do not grant paid entitlements.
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

  const findActive =
    billingRepository.findActiveOrTrialingSubscriptionInternalByUserId ||
    billingRepository.findActiveOrTrialingSubscriptionByUserId;
  const findLatest =
    billingRepository.findLatestSubscriptionInternalByUserId ||
    billingRepository.findLatestSubscriptionByUserId;

  let candidate = await findActive(userId);
  if (!candidate) {
    candidate = await findLatest(userId);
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
    billingIntervals: plan.id === PLANS.FREE ? [] : ["MONTHLY", "ANNUAL"],
    checkoutAvailable:
      plan.id === PLANS.FREE
        ? { MONTHLY: false, ANNUAL: false }
        : {
            MONTHLY: isPlanIntervalCheckoutConfigured(plan.id, "MONTHLY"),
            ANNUAL: isPlanIntervalCheckoutConfigured(plan.id, "ANNUAL"),
          },
    trial: plan.trial,
    limits: plan.limits,
    features: plan.features,
  }));
};

const getCurrentSubscription = async (userId) => {
  const { subscription, effectiveStatus, hasPaidAccess, planConfig } =
    await resolveEffectiveSubscription(userId);

  if (hasPaidAccess && subscription) {
    const hasStripeSubscription = Boolean(subscription.stripeSubscriptionId);
    return {
      id: subscription.id,
      plan: subscription.plan,
      planName: planConfig.name,
      billingInterval: subscription.billingInterval,
      status: subscription.status,
      hasPaidAccess: true,
      isTrialing: subscription.status === SUBSCRIPTION_STATUSES.TRIALING,
      trialStart: subscription.trialStart ?? null,
      trialEnd: subscription.trialEnd ?? null,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd: subscription.currentPeriodEnd,
      cancelAtPeriodEnd: Boolean(subscription.cancelAtPeriodEnd),
      canceledAt: subscription.canceledAt ?? null,
      endedAt: subscription.endedAt ?? null,
      provider: hasStripeSubscription
        ? STRIPE_PROVIDER
        : subscription.isDevelopmentOnly
          ? "development"
          : null,
      hasStripeSubscription,
      canReactivate: Boolean(subscription.cancelAtPeriodEnd),
      isDevelopmentOnly: Boolean(subscription.isDevelopmentOnly),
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
    provider: null,
    hasStripeSubscription: false,
    canReactivate: false,
    isDevelopmentOnly: false,
    lastSubscription: subscription
      ? {
          id: subscription.id,
          plan: subscription.plan,
          billingInterval: subscription.billingInterval,
          status: effectiveStatus,
          canceledAt: subscription.canceledAt ?? null,
          endedAt: subscription.endedAt ?? null,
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
    throw createHttpError("Invalid pagination parameters", 400, {
      details: parsedQuery.error.issues,
    });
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
    subscriptions: subscriptions.map(billingRepository.toPublicSubscription),
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
    },
  };
};

/**
 * Ensures the authenticated user has a Stripe Customer ID, creating one lazily
 * and reusing any existing record to prevent duplicates.
 */
const ensureStripeCustomer = async (userId) => {
  const user = await billingRepository.findUserById(userId);
  if (!user) {
    throw createHttpError("User not found", 404);
  }

  if (user.stripeCustomerId) {
    return user.stripeCustomerId;
  }

  const stripe = stripeClient.getStripeClient();
  const customer = await stripe.customers.create(
    {
      email: user.email || undefined,
      name: user.name || undefined,
      metadata: {
        userId: user.id,
      },
    },
    {
      idempotencyKey: `linkfork-customer-${user.id}`,
    }
  );

  const updatedUser = await billingRepository.setUserStripeCustomerIdIfEmpty(
    user.id,
    customer.id
  );

  return updatedUser?.stripeCustomerId || customer.id;
};

/**
 * Creates a Stripe Checkout Session for the authenticated user using trusted
 * server-side Price ID resolution. Never grants paid access directly.
 */
const createCheckoutSession = async (userId, payload) => {
  if (!userId) {
    throw createHttpError("Authentication required", 401);
  }

  const parsed = createCheckoutSchema.safeParse(payload);
  if (!parsed.success) {
    throw createHttpError("Invalid checkout payload", 400, {
      details: parsed.error.issues,
    });
  }

  const { plan, billingInterval } = parsed.data;

  // Fail safely when Stripe SDK or price/URL configuration is missing.
  const stripe = stripeClient.getStripeClient();
  const priceId = getStripePriceId(plan, billingInterval);
  if (!priceId) {
    throw createHttpError(
      `Stripe Price ID is not configured for ${plan} (${billingInterval}).`,
      503,
      { code: BILLING_ERROR_CODES.PRICE_NOT_CONFIGURED }
    );
  }

  const { successUrl, cancelUrl } = getCheckoutUrls();
  if (!successUrl || !cancelUrl) {
    throw createHttpError(
      "Stripe Checkout redirect URLs are not configured on this server.",
      503,
      { code: BILLING_ERROR_CODES.STRIPE_NOT_CONFIGURED }
    );
  }

  const { hasPaidAccess } = await resolveEffectiveSubscription(userId);
  if (hasPaidAccess) {
    throw createHttpError(
      "User already has an active or trialing subscription.",
      409,
      { code: BILLING_ERROR_CODES.SUBSCRIPTION_CONFLICT }
    );
  }

  const stripeCustomerId = await ensureStripeCustomer(userId);
  const { trialDays } = getStripeConfig();

  const subscriptionData = {
    metadata: {
      userId,
      plan,
      billingInterval,
    },
  };

  if (trialDays && trialDays > 0) {
    subscriptionData.trial_period_days = trialDays;
  }

  let session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: stripeCustomerId,
      client_reference_id: userId,
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      success_url: successUrl,
      cancel_url: cancelUrl,
      allow_promotion_codes: true,
      metadata: {
        userId,
        plan,
        billingInterval,
      },
      subscription_data: subscriptionData,
    });
  } catch (err) {
    if (err.statusCode) {
      throw err;
    }
    throw createHttpError(
      "Failed to create Stripe Checkout session.",
      502,
      { code: BILLING_ERROR_CODES.CHECKOUT_FAILED }
    );
  }

  if (!session?.url) {
    throw createHttpError(
      "Stripe did not return a Checkout URL.",
      502,
      { code: BILLING_ERROR_CODES.CHECKOUT_FAILED }
    );
  }

  return {
    sessionId: session.id,
    checkoutUrl: session.url,
    plan,
    billingInterval,
  };
};

const activateDevSubscription = async (userId, payload) => {
  if (!userId) {
    throw createHttpError("Authentication required", 401);
  }

  if (!isDevSubscriptionActivationEnabled()) {
    throw createHttpError(
      "Development-only subscription activation is disabled.",
      403,
      { code: BILLING_ERROR_CODES.DEV_BILLING_DISABLED }
    );
  }

  const parsed = activateDevSubscriptionSchema.safeParse(payload);
  if (!parsed.success) {
    throw createHttpError("Invalid subscription activation payload", 400, {
      details: parsed.error.issues,
    });
  }

  const user = await billingRepository.findUserById(userId);
  if (!user) {
    throw createHttpError("User not found", 404);
  }

  const { hasPaidAccess } = await resolveEffectiveSubscription(userId);
  if (hasPaidAccess) {
    throw createHttpError(
      "User already has an active or trialing subscription",
      409,
      { code: BILLING_ERROR_CODES.SUBSCRIPTION_CONFLICT }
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
    subscription: billingRepository.toPublicSubscription(subscription),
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
    throw createHttpError("Invalid cancellation payload", 400, {
      details: parsed.error.issues,
    });
  }

  const { subscription, hasPaidAccess } =
    await resolveEffectiveSubscription(userId);

  if (!hasPaidAccess || !subscription) {
    throw createHttpError(
      "No active or trialing subscription found to cancel",
      404,
      { code: BILLING_ERROR_CODES.SUBSCRIPTION_NOT_FOUND }
    );
  }

  if (!parsed.data.immediate && subscription.cancelAtPeriodEnd) {
    throw createHttpError(
      "Subscription is already scheduled for cancellation at the end of the current period",
      409,
      { code: BILLING_ERROR_CODES.SUBSCRIPTION_CONFLICT }
    );
  }

  const now = new Date();

  if (subscription.stripeSubscriptionId) {
    const stripe = stripeClient.getStripeClient();

    if (parsed.data.immediate) {
      const stripeSub = await stripe.subscriptions.cancel(
        subscription.stripeSubscriptionId
      );
      const { currentPeriodStart, currentPeriodEnd } =
        extractStripePeriodDates(stripeSub);

      const updated = await billingRepository.updateSubscriptionById(
        subscription.id,
        {
          status: mapStripeSubscriptionStatus(stripeSub.status || "canceled"),
          cancelAtPeriodEnd: false,
          canceledAt: toDateOrNull(stripeSub.canceled_at) || now,
          endedAt: toDateOrNull(stripeSub.ended_at) || now,
          currentPeriodStart,
          currentPeriodEnd,
        }
      );

      return {
        subscription: billingRepository.toPublicSubscription(updated),
        cancellationType: "immediate",
      };
    }

    const stripeSub = await stripe.subscriptions.update(
      subscription.stripeSubscriptionId,
      { cancel_at_period_end: true }
    );
    const { currentPeriodStart, currentPeriodEnd } =
      extractStripePeriodDates(stripeSub);

    const updated = await billingRepository.updateSubscriptionById(
      subscription.id,
      {
        status: mapStripeSubscriptionStatus(stripeSub.status),
        cancelAtPeriodEnd: Boolean(stripeSub.cancel_at_period_end),
        canceledAt: toDateOrNull(stripeSub.canceled_at) || now,
        currentPeriodStart,
        currentPeriodEnd,
      }
    );

    return {
      subscription: billingRepository.toPublicSubscription(updated),
      cancellationType: "period_end",
    };
  }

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
      subscription: billingRepository.toPublicSubscription(updated),
      cancellationType: "immediate",
    };
  }

  const updated = await billingRepository.updateSubscriptionById(
    subscription.id,
    {
      cancelAtPeriodEnd: true,
      canceledAt: now,
    }
  );

  return {
    subscription: billingRepository.toPublicSubscription(updated),
    cancellationType: "period_end",
  };
};

/**
 * Reactivates a subscription that is still within its paid/trial period
 * and scheduled for cancellation at period end.
 */
const reactivateSubscription = async (userId) => {
  if (!userId) {
    throw createHttpError("Authentication required", 401);
  }

  const { subscription, hasPaidAccess } =
    await resolveEffectiveSubscription(userId);

  if (!hasPaidAccess || !subscription) {
    throw createHttpError(
      "No active or trialing subscription found to reactivate.",
      404,
      { code: BILLING_ERROR_CODES.SUBSCRIPTION_NOT_FOUND }
    );
  }

  if (!subscription.cancelAtPeriodEnd) {
    throw createHttpError(
      "Subscription is not scheduled for cancellation.",
      409,
      { code: BILLING_ERROR_CODES.REACTIVATION_NOT_SUPPORTED }
    );
  }

  if (subscription.stripeSubscriptionId) {
    const stripe = stripeClient.getStripeClient();
    const stripeSub = await stripe.subscriptions.update(
      subscription.stripeSubscriptionId,
      { cancel_at_period_end: false }
    );
    const { currentPeriodStart, currentPeriodEnd } =
      extractStripePeriodDates(stripeSub);

    const updated = await billingRepository.updateSubscriptionById(
      subscription.id,
      {
        status: mapStripeSubscriptionStatus(stripeSub.status),
        cancelAtPeriodEnd: Boolean(stripeSub.cancel_at_period_end),
        canceledAt: toDateOrNull(stripeSub.canceled_at),
        endedAt: toDateOrNull(stripeSub.ended_at),
        currentPeriodStart,
        currentPeriodEnd,
      }
    );

    return {
      subscription: billingRepository.toPublicSubscription(updated),
    };
  }

  const updated = await billingRepository.updateSubscriptionById(
    subscription.id,
    {
      cancelAtPeriodEnd: false,
      canceledAt: null,
    }
  );

  return {
    subscription: billingRepository.toPublicSubscription(updated),
  };
};

/**
 * Resolves the LinkFork userId owning a verified Stripe subscription event.
 * Never trusts metadata alone if it contradicts an existing Stripe customer mapping.
 */
const resolveUserIdForStripeSubscription = async (
  stripeSub,
  existingSubscription
) => {
  if (existingSubscription?.userId) {
    return existingSubscription.userId;
  }

  const stripeCustomerId = extractStripeCustomerId(stripeSub);
  if (stripeCustomerId) {
    const userByCustomer =
      await billingRepository.findUserByStripeCustomerId(stripeCustomerId);
    if (userByCustomer) {
      return userByCustomer.id;
    }
  }

  const metadataUserId = stripeSub?.metadata?.userId;
  if (metadataUserId && typeof metadataUserId === "string") {
    const user = await billingRepository.findUserById(metadataUserId);
    if (!user) {
      return null;
    }
    if (
      user.stripeCustomerId &&
      stripeCustomerId &&
      user.stripeCustomerId !== stripeCustomerId
    ) {
      throw createHttpError(
        "Stripe customer mismatch for subscription metadata userId.",
        409,
        { code: BILLING_ERROR_CODES.SUBSCRIPTION_CONFLICT }
      );
    }
    return user.id;
  }

  return null;
};

/**
 * Synchronizes a verified Stripe Subscription object into MongoDB while preserving
 * subscription history and protecting against out-of-order webhook deliveries.
 */
const syncStripeSubscription = async (
  stripeSub,
  eventCreatedAt,
  options = {}
) => {
  const {
    forceStatus = null,
    authoritative = false,
    fallbackUserId = null,
  } = options;

  const stripeSubscriptionId = stripeSub?.id;
  if (!stripeSubscriptionId) {
    return { subscription: null, userId: null, stale: false };
  }

  const existing =
    await billingRepository.findSubscriptionByStripeSubscriptionId(
      stripeSubscriptionId
    );

  // Guard against older out-of-order webhook events overwriting newer state.
  if (
    !authoritative &&
    existing?.lastStripeEventCreatedAt &&
    eventCreatedAt &&
    eventCreatedAt < new Date(existing.lastStripeEventCreatedAt)
  ) {
    return { subscription: existing, userId: existing.userId, stale: true };
  }

  const stripeCustomerId = extractStripeCustomerId(stripeSub);
  const stripePriceId = extractStripePriceId(stripeSub);
  const mappedFromPrice = resolvePlanByStripePriceId(stripePriceId);

  const plan = mappedFromPrice?.plan || existing?.plan || null;
  const billingInterval =
    mappedFromPrice?.billingInterval || existing?.billingInterval || null;

  if (!plan || !billingInterval) {
    throw createHttpError(
      `Unrecognized Stripe Price ID on subscription ${stripeSubscriptionId}.`,
      500,
      { code: BILLING_ERROR_CODES.PRICE_NOT_CONFIGURED }
    );
  }

  let userId = await resolveUserIdForStripeSubscription(stripeSub, existing);
  if (!userId && fallbackUserId) {
    const fallbackUser = await billingRepository.findUserById(fallbackUserId);
    if (
      fallbackUser &&
      (!fallbackUser.stripeCustomerId ||
        !stripeCustomerId ||
        fallbackUser.stripeCustomerId === stripeCustomerId)
    ) {
      userId = fallbackUser.id;
    }
  }

  if (!userId) {
    throw createHttpError(
      `Unable to resolve LinkFork user for Stripe subscription ${stripeSubscriptionId}.`,
      500
    );
  }

  if (stripeCustomerId) {
    await billingRepository.setUserStripeCustomerIdIfEmpty(
      userId,
      stripeCustomerId
    );
  }

  const { currentPeriodStart, currentPeriodEnd } =
    extractStripePeriodDates(stripeSub);

  let nextStatus = forceStatus || mapStripeSubscriptionStatus(stripeSub.status);
  const trialStart = toDateOrNull(stripeSub.trial_start);
  const trialEnd = toDateOrNull(stripeSub.trial_end);
  const canceledAt = toDateOrNull(stripeSub.canceled_at);
  const endedAt =
    toDateOrNull(stripeSub.ended_at) ||
    (nextStatus === SUBSCRIPTION_STATUSES.CANCELED ||
    nextStatus === SUBSCRIPTION_STATUSES.EXPIRED
      ? new Date()
      : null);

  let nextEventTimestamp = eventCreatedAt || null;
  if (
    existing?.lastStripeEventCreatedAt &&
    (!nextEventTimestamp ||
      new Date(existing.lastStripeEventCreatedAt) > nextEventTimestamp)
  ) {
    nextEventTimestamp = new Date(existing.lastStripeEventCreatedAt);
  }

  const updateData = {
    plan,
    billingInterval,
    status: nextStatus,
    trialStart,
    trialEnd,
    currentPeriodStart,
    currentPeriodEnd,
    cancelAtPeriodEnd:
      nextStatus === SUBSCRIPTION_STATUSES.CANCELED
        ? false
        : Boolean(stripeSub.cancel_at_period_end),
    canceledAt,
    endedAt,
    isDevelopmentOnly: false,
    stripeCustomerId,
    stripeSubscriptionId,
    stripePriceId,
    lastStripeEventCreatedAt: nextEventTimestamp,
  };

  const saved = existing
    ? await billingRepository.updateSubscriptionById(existing.id, updateData)
    : await billingRepository.createSubscription({
        userId,
        ...updateData,
      });

  return { subscription: saved, userId, stale: false };
};

const processStripeEventByType = async (event, eventCreatedAt) => {
  const obj = event.data?.object || {};

  switch (event.type) {
    case "checkout.session.completed": {
      if (obj.mode !== "subscription") {
        return { ignored: true };
      }

      const fallbackUserId = obj.client_reference_id || obj.metadata?.userId || null;
      const stripeCustomerId = extractStripeCustomerId(obj);

      if (fallbackUserId && stripeCustomerId) {
        const user = await billingRepository.findUserById(fallbackUserId);
        if (user && !user.stripeCustomerId) {
          await billingRepository.setUserStripeCustomerIdIfEmpty(
            user.id,
            stripeCustomerId
          );
        }
      }

      const stripeSubscriptionId = extractSubscriptionIdFromSession(obj);
      if (!stripeSubscriptionId) {
        return { ignored: true, userId: fallbackUserId };
      }

      const stripe = stripeClient.getStripeClient();
      const stripeSub = await stripe.subscriptions.retrieve(stripeSubscriptionId);

      // Never treat an unpaid checkout session as granting paid entitlements.
      const paymentStatus = obj.payment_status;
      const forceStatus =
        paymentStatus === "unpaid" &&
        (stripeSub.status === "active" || stripeSub.status === "trialing")
          ? SUBSCRIPTION_STATUSES.INCOMPLETE
          : null;

      return syncStripeSubscription(stripeSub, eventCreatedAt, {
        authoritative: true,
        forceStatus,
        fallbackUserId,
      });
    }

    case "customer.subscription.created":
    case "customer.subscription.updated": {
      return syncStripeSubscription(obj, eventCreatedAt);
    }

    case "customer.subscription.deleted": {
      return syncStripeSubscription(obj, eventCreatedAt, {
        forceStatus: SUBSCRIPTION_STATUSES.CANCELED,
      });
    }

    case "invoice.paid": {
      const stripeSubscriptionId = extractSubscriptionIdFromInvoice(obj);
      if (!stripeSubscriptionId) {
        return { ignored: true };
      }

      const stripe = stripeClient.getStripeClient();
      const stripeSub = await stripe.subscriptions.retrieve(stripeSubscriptionId);

      return syncStripeSubscription(stripeSub, eventCreatedAt, {
        authoritative: true,
      });
    }

    case "invoice.payment_failed": {
      const stripeSubscriptionId = extractSubscriptionIdFromInvoice(obj);
      if (!stripeSubscriptionId) {
        return { ignored: true };
      }

      const stripe = stripeClient.getStripeClient();
      const stripeSub = await stripe.subscriptions.retrieve(stripeSubscriptionId);
      const mapped = mapStripeSubscriptionStatus(stripeSub.status);

      // Payment failure must never be treated as an active renewal.
      const forceStatus =
        mapped === SUBSCRIPTION_STATUSES.ACTIVE ||
        mapped === SUBSCRIPTION_STATUSES.TRIALING
          ? SUBSCRIPTION_STATUSES.PAST_DUE
          : null;

      return syncStripeSubscription(stripeSub, eventCreatedAt, {
        authoritative: true,
        forceStatus,
      });
    }

    case "customer.subscription.trial_will_end": {
      const existing = obj.id
        ? await billingRepository.findSubscriptionByStripeSubscriptionId(obj.id)
        : null;
      const userId = await resolveUserIdForStripeSubscription(obj, existing);

      // Keep local state synchronized without overriding paid status.
      if (existing) {
        return {
          subscription: existing,
          userId: userId || existing.userId,
          stale: false,
        };
      }
      return {
        subscription: null,
        userId,
        ignored: false,
      };
    }

    default:
      return { ignored: true };
  }
};

/**
 * Verifies, deduplicates, persists, and processes incoming Stripe webhook events.
 * Raw request body is required for cryptographic signature verification.
 */
const handleStripeWebhook = async (rawBody, signatureHeader) => {
  const event = stripeClient.constructWebhookEvent(rawBody, signatureHeader);
  const eventCreatedAt = toDateOrNull(event.created);

  let billingEvent = await billingRepository.findBillingEventByProviderEventId(
    STRIPE_PROVIDER,
    event.id
  );

  if (billingEvent) {
    if (
      billingEvent.status === BILLING_EVENT_STATUSES.PROCESSED ||
      billingEvent.status === BILLING_EVENT_STATUSES.IGNORED
    ) {
      return {
        received: true,
        duplicate: true,
        eventId: event.id,
        eventType: event.type,
        status: billingEvent.status,
      };
    }

    // Safely retry previously FAILED or stalled PENDING event.
    billingEvent = await billingRepository.updateBillingEventById(
      billingEvent.id,
      {
        status: BILLING_EVENT_STATUSES.PENDING,
        attemptCount: (billingEvent.attemptCount || 0) + 1,
        errorMessage: null,
      }
    );
  } else {
    try {
      billingEvent = await billingRepository.createBillingEvent({
        provider: STRIPE_PROVIDER,
        providerEventId: event.id,
        eventType: event.type,
        status: BILLING_EVENT_STATUSES.PENDING,
        payload: sanitizeEventPayloadForStorage(event),
        providerEventCreatedAt: eventCreatedAt,
        attemptCount: 1,
      });
    } catch (err) {
      // Concurrent duplicate delivery hit unique (provider, providerEventId) constraint.
      if (err?.code === "P2002") {
        const existing =
          await billingRepository.findBillingEventByProviderEventId(
            STRIPE_PROVIDER,
            event.id
          );
        return {
          received: true,
          duplicate: true,
          eventId: event.id,
          eventType: event.type,
          status: existing?.status || BILLING_EVENT_STATUSES.PENDING,
        };
      }
      throw err;
    }
  }

  try {
    const result = await processStripeEventByType(event, eventCreatedAt);
    const finalStatus = result?.ignored
      ? BILLING_EVENT_STATUSES.IGNORED
      : BILLING_EVENT_STATUSES.PROCESSED;

    await billingRepository.updateBillingEventById(billingEvent.id, {
      status: finalStatus,
      processedAt: new Date(),
      userId: result?.userId || result?.subscription?.userId || null,
      subscriptionId: result?.subscription?.id || null,
      errorMessage: null,
    });

    return {
      received: true,
      duplicate: false,
      stale: Boolean(result?.stale),
      eventId: event.id,
      eventType: event.type,
      status: finalStatus,
    };
  } catch (err) {
    const safeErrorMessage =
      typeof err?.message === "string"
        ? err.message.slice(0, 500)
        : "Webhook processing failed";

    await billingRepository.updateBillingEventById(billingEvent.id, {
      status: BILLING_EVENT_STATUSES.FAILED,
      errorMessage: safeErrorMessage,
    });

    throw err;
  }
};

const getEntitlements = async (userId) => {
  const { effectivePlan, effectiveStatus, hasPaidAccess, subscription, planConfig } =
    await resolveEffectiveSubscription(userId);

  return {
    plan: effectivePlan,
    status: hasPaidAccess ? effectiveStatus : SUBSCRIPTION_STATUSES.FREE,
    hasPaidAccess,
    billingInterval:
      hasPaidAccess && subscription ? subscription.billingInterval : null,
    features: { ...planConfig.features },
    limits: {
      maxUrls: planConfig.limits.maxUrls,
      monthlyClicks: planConfig.limits.monthlyClicks,
    },
    unlimited: {
      maxUrls: planConfig.limits.maxUrls === null,
      monthlyClicks: planConfig.limits.monthlyClicks === null,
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

  return {
    plan: entitlements.plan,
    status: entitlements.status,
    period: {
      start,
      end,
    },
    urls: formatUsageMetric(urlIds.length, entitlements.limits.maxUrls),
    monthlyClicks: formatUsageMetric(
      monthlyClicksUsed,
      entitlements.limits.monthlyClicks
    ),
  };
};

const assertCanCreateUrl = async (userId) => {
  const [entitlements, urlIds] = await Promise.all([
    getEntitlements(userId),
    billingRepository.getUserUrlIds(userId),
  ]);

  const maxUrls = entitlements.limits.maxUrls;
  const currentUsage = urlIds.length;

  // Only explicit null means unlimited; missing/invalid values fail closed.
  if (maxUrls !== null) {
    const effectiveLimit =
      typeof maxUrls === "number" && Number.isFinite(maxUrls) && maxUrls >= 0
        ? maxUrls
        : 0;

    if (currentUsage >= effectiveLimit) {
      const planConfig = getPlanConfig(entitlements.plan);
      throw createHttpError(
        `URL limit reached for the ${planConfig.name} plan (${effectiveLimit} URLs max). Upgrade your plan to create more URLs.`,
        403,
        {
          code: BILLING_ERROR_CODES.PLAN_LIMIT_REACHED,
          meta: {
            metric: "urls",
            currentPlan: entitlements.plan,
            requiredPlan: getNextPlanForLimit(entitlements.plan, "maxUrls"),
            limit: effectiveLimit,
            currentUsage,
            remaining: 0,
          },
        }
      );
    }
  }

  return entitlements;
};

const assertFeatureAccess = async (userId, featureKey) => {
  const entitlements = await getEntitlements(userId);

  if (!entitlements.features[featureKey]) {
    const planConfig = getPlanConfig(entitlements.plan);
    throw createHttpError(
      `Your current ${planConfig.name} plan does not include access to ${featureKey}. Upgrade your plan to unlock this feature.`,
      403,
      {
        code: BILLING_ERROR_CODES.FEATURE_NOT_INCLUDED,
        meta: {
          feature: featureKey,
          currentPlan: entitlements.plan,
          requiredPlan: getRequiredPlanForFeature(featureKey),
        },
      }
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

  const effectiveLimit =
    typeof maxMonthlyClicks === "number" &&
    Number.isFinite(maxMonthlyClicks) &&
    maxMonthlyClicks >= 0
      ? maxMonthlyClicks
      : 0;

  const { start, end } = getUtcMonthWindow();
  const urlIds = await billingRepository.getUserUrlIds(userId);
  const monthlyClicksUsed = await billingRepository.countMonthlyClicksByUrlIds(
    urlIds,
    start,
    end
  );

  if (monthlyClicksUsed >= effectiveLimit) {
    const planConfig = getPlanConfig(entitlements.plan);
    throw createHttpError(
      `Monthly click limit reached for the ${planConfig.name} plan (${effectiveLimit} clicks/month).`,
      403,
      {
        code: BILLING_ERROR_CODES.PLAN_LIMIT_REACHED,
        meta: {
          metric: "monthlyClicks",
          currentPlan: entitlements.plan,
          requiredPlan: getNextPlanForLimit(entitlements.plan, "monthlyClicks"),
          limit: effectiveLimit,
          currentUsage: monthlyClicksUsed,
          remaining: 0,
        },
      }
    );
  }

  return entitlements;
};

module.exports = {
  mapStripeSubscriptionStatus,
  extractStripePeriodDates,
  extractSubscriptionIdFromInvoice,
  evaluateSubscriptionAccess,
  resolveEffectiveSubscription,
  getPlans,
  getCurrentSubscription,
  getSubscriptionHistory,
  ensureStripeCustomer,
  createCheckoutSession,
  activateDevSubscription,
  cancelSubscription,
  reactivateSubscription,
  syncStripeSubscription,
  handleStripeWebhook,
  getEntitlements,
  getUsage,
  assertCanCreateUrl,
  assertFeatureAccess,
  assertWithinMonthlyClickLimit,
};
