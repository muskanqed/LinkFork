const prisma = require("../../config/db");
const { SUBSCRIPTION_STATUSES } = require("./billing.config");

const subscriptionPublicSelect = {
  id: true,
  userId: true,
  plan: true,
  billingInterval: true,
  status: true,
  trialStart: true,
  trialEnd: true,
  currentPeriodStart: true,
  currentPeriodEnd: true,
  cancelAtPeriodEnd: true,
  canceledAt: true,
  endedAt: true,
  isDevelopmentOnly: true,
  createdAt: true,
  updatedAt: true,
};

const subscriptionInternalSelect = {
  ...subscriptionPublicSelect,
  stripeCustomerId: true,
  stripeSubscriptionId: true,
  stripePriceId: true,
  lastStripeEventCreatedAt: true,
};

const toPublicSubscription = (subscription) => {
  if (!subscription) {
    return null;
  }

  return {
    id: subscription.id,
    userId: subscription.userId,
    plan: subscription.plan,
    billingInterval: subscription.billingInterval,
    status: subscription.status,
    trialStart: subscription.trialStart ?? null,
    trialEnd: subscription.trialEnd ?? null,
    currentPeriodStart: subscription.currentPeriodStart,
    currentPeriodEnd: subscription.currentPeriodEnd,
    cancelAtPeriodEnd: Boolean(subscription.cancelAtPeriodEnd),
    canceledAt: subscription.canceledAt ?? null,
    endedAt: subscription.endedAt ?? null,
    isDevelopmentOnly: Boolean(subscription.isDevelopmentOnly),
    createdAt: subscription.createdAt,
    updatedAt: subscription.updatedAt,
  };
};

const findUserById = async (userId) => {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      stripeCustomerId: true,
    },
  });
};

const findUserByStripeCustomerId = async (stripeCustomerId) => {
  if (!stripeCustomerId) {
    return null;
  }
  return prisma.user.findFirst({
    where: { stripeCustomerId },
    select: {
      id: true,
      name: true,
      email: true,
      stripeCustomerId: true,
    },
  });
};

/**
 * Sets stripeCustomerId only if the user does not already have one,
 * preventing race conditions from overwriting an existing customer link.
 */
const setUserStripeCustomerIdIfEmpty = async (userId, stripeCustomerId) => {
  await prisma.user.updateMany({
    where: {
      id: userId,
      OR: [
        { stripeCustomerId: null },
        { stripeCustomerId: { isSet: false } },
      ],
    },
    data: { stripeCustomerId },
  });

  return findUserById(userId);
};

const findLatestSubscriptionByUserId = async (userId) => {
  return prisma.subscription.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: subscriptionPublicSelect,
  });
};

const findLatestSubscriptionInternalByUserId = async (userId) => {
  return prisma.subscription.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: subscriptionInternalSelect,
  });
};

const findActiveOrTrialingSubscriptionByUserId = async (userId) => {
  return prisma.subscription.findFirst({
    where: {
      userId,
      status: {
        in: [SUBSCRIPTION_STATUSES.TRIALING, SUBSCRIPTION_STATUSES.ACTIVE],
      },
    },
    orderBy: { createdAt: "desc" },
    select: subscriptionPublicSelect,
  });
};

const findActiveOrTrialingSubscriptionInternalByUserId = async (userId) => {
  return prisma.subscription.findFirst({
    where: {
      userId,
      status: {
        in: [SUBSCRIPTION_STATUSES.TRIALING, SUBSCRIPTION_STATUSES.ACTIVE],
      },
    },
    orderBy: { createdAt: "desc" },
    select: subscriptionInternalSelect,
  });
};

const findSubscriptionByStripeSubscriptionId = async (stripeSubscriptionId) => {
  if (!stripeSubscriptionId) {
    return null;
  }
  return prisma.subscription.findFirst({
    where: { stripeSubscriptionId },
    orderBy: { createdAt: "desc" },
    select: subscriptionInternalSelect,
  });
};

const findSubscriptionHistoryPaginated = async (userId, skip, limit) => {
  return prisma.subscription.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    skip,
    take: limit,
    select: subscriptionPublicSelect,
  });
};

const countSubscriptionsByUserId = async (userId) => {
  return prisma.subscription.count({
    where: { userId },
  });
};

const createSubscription = async (data) => {
  return prisma.subscription.create({
    data,
    select: subscriptionInternalSelect,
  });
};

const updateSubscriptionById = async (id, data) => {
  return prisma.subscription.update({
    where: { id },
    data,
    select: subscriptionInternalSelect,
  });
};

const findBillingEventByProviderEventId = async (provider, providerEventId) => {
  return prisma.billingEvent.findUnique({
    where: {
      provider_providerEventId: {
        provider,
        providerEventId,
      },
    },
  });
};

const createBillingEvent = async (data) => {
  return prisma.billingEvent.create({ data });
};

const updateBillingEventById = async (id, data) => {
  return prisma.billingEvent.update({
    where: { id },
    data,
  });
};

const getUserUrlIds = async (userId) => {
  const urls = await prisma.url.findMany({
    where: { userId },
    select: { id: true },
  });
  return urls.map((u) => u.id);
};

const countMonthlyClicksByUrlIds = async (urlIds, monthStart, monthEnd) => {
  if (!urlIds || urlIds.length === 0) {
    return 0;
  }

  return prisma.click.count({
    where: {
      urlId: { in: urlIds },
      createdAt: {
        gte: monthStart,
        lt: monthEnd,
      },
    },
  });
};

module.exports = {
  toPublicSubscription,
  findUserById,
  findUserByStripeCustomerId,
  setUserStripeCustomerIdIfEmpty,
  findLatestSubscriptionByUserId,
  findLatestSubscriptionInternalByUserId,
  findActiveOrTrialingSubscriptionByUserId,
  findActiveOrTrialingSubscriptionInternalByUserId,
  findSubscriptionByStripeSubscriptionId,
  findSubscriptionHistoryPaginated,
  countSubscriptionsByUserId,
  createSubscription,
  updateSubscriptionById,
  findBillingEventByProviderEventId,
  createBillingEvent,
  updateBillingEventById,
  getUserUrlIds,
  countMonthlyClicksByUrlIds,
};
