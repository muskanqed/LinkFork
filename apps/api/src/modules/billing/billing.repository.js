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

const findUserById = async (userId) => {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      stripeCustomerId: true,
    },
  });
};

const findLatestSubscriptionByUserId = async (userId) => {
  return prisma.subscription.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: subscriptionPublicSelect,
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
    select: subscriptionPublicSelect,
  });
};

const updateSubscriptionById = async (id, data) => {
  return prisma.subscription.update({
    where: { id },
    data,
    select: subscriptionPublicSelect,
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
  findUserById,
  findLatestSubscriptionByUserId,
  findActiveOrTrialingSubscriptionByUserId,
  findSubscriptionHistoryPaginated,
  countSubscriptionsByUserId,
  createSubscription,
  updateSubscriptionById,
  getUserUrlIds,
  countMonthlyClicksByUrlIds,
};
