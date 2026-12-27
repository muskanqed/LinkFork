const normalizeEnvString = (value) => {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim();
};

const isValidHttpUrl = (value) => {
  if (!value) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
};

const parseOptionalNonNegativeInt = (value) => {
  const normalized = normalizeEnvString(value);
  if (!normalized) {
    return null;
  }
  const parsed = Number(normalized);
  if (!Number.isInteger(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
};

const getStripePriceMap = () => ({
  PRO: {
    MONTHLY: normalizeEnvString(process.env.STRIPE_PRO_MONTHLY_PRICE_ID),
    ANNUAL: normalizeEnvString(process.env.STRIPE_PRO_ANNUAL_PRICE_ID),
  },
  BUSINESS: {
    MONTHLY: normalizeEnvString(process.env.STRIPE_BUSINESS_MONTHLY_PRICE_ID),
    ANNUAL: normalizeEnvString(process.env.STRIPE_BUSINESS_ANNUAL_PRICE_ID),
  },
});

const getStripePriceId = (plan, billingInterval) => {
  const map = getStripePriceMap();
  return map[plan]?.[billingInterval] || "";
};

const resolvePlanByStripePriceId = (priceId) => {
  const normalized = normalizeEnvString(priceId);
  if (!normalized) {
    return null;
  }

  const map = getStripePriceMap();
  for (const [plan, intervals] of Object.entries(map)) {
    for (const [billingInterval, configuredPriceId] of Object.entries(intervals)) {
      if (configuredPriceId && configuredPriceId === normalized) {
        return { plan, billingInterval };
      }
    }
  }

  return null;
};

const getStripeConfig = () => ({
  secretKey: normalizeEnvString(process.env.STRIPE_SECRET_KEY),
  webhookSecret: normalizeEnvString(process.env.STRIPE_WEBHOOK_SECRET),
  prices: getStripePriceMap(),
  trialDays: parseOptionalNonNegativeInt(process.env.STRIPE_TRIAL_DAYS),
});

const isStripeSecretConfigured = () => {
  return Boolean(normalizeEnvString(process.env.STRIPE_SECRET_KEY));
};

const isPlanIntervalCheckoutConfigured = (plan, billingInterval) => {
  if (!isStripeSecretConfigured()) {
    return false;
  }
  return Boolean(getStripePriceId(plan, billingInterval));
};

const getClientUrl = () => {
  const clientUrl = normalizeEnvString(process.env.CLIENT_URL).replace(/\/+$/, "");
  return isValidHttpUrl(clientUrl) ? clientUrl : "";
};

const getCheckoutUrls = () => {
  const explicitSuccess = normalizeEnvString(
    process.env.STRIPE_CHECKOUT_SUCCESS_URL
  );
  const explicitCancel = normalizeEnvString(
    process.env.STRIPE_CHECKOUT_CANCEL_URL
  );
  const clientUrl = getClientUrl();

  const successUrl =
    explicitSuccess ||
    (clientUrl
      ? `${clientUrl}/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`
      : "");
  const cancelUrl =
    explicitCancel || (clientUrl ? `${clientUrl}/billing?checkout=canceled` : "");

  return {
    successUrl: isValidHttpUrl(successUrl) ? successUrl : "",
    cancelUrl: isValidHttpUrl(cancelUrl) ? cancelUrl : "",
  };
};

module.exports = {
  getStripeConfig,
  getStripePriceMap,
  getStripePriceId,
  resolvePlanByStripePriceId,
  isStripeSecretConfigured,
  isPlanIntervalCheckoutConfigured,
  getClientUrl,
  getCheckoutUrls,
  isValidHttpUrl,
};
