const Stripe = require("stripe");
const { getStripeConfig } = require("../../config/env");

let cachedClient = null;
let cachedSecretKey = "";

const createStripeConfigError = (message, code = "STRIPE_NOT_CONFIGURED") => {
  const error = new Error(message);
  error.statusCode = 503;
  error.code = code;
  return error;
};

/**
 * Lazily initializes and caches the official Stripe SDK client.
 * Fails safely with HTTP 503 when STRIPE_SECRET_KEY is not configured.
 */
const getStripeClient = () => {
  const { secretKey } = getStripeConfig();
  if (!secretKey) {
    throw createStripeConfigError(
      "Stripe billing is not configured on this server.",
      "STRIPE_NOT_CONFIGURED"
    );
  }

  if (!cachedClient || cachedSecretKey !== secretKey) {
    cachedClient = new Stripe(secretKey, {
      maxNetworkRetries: 2,
      appInfo: {
        name: "LinkFork API",
        version: "1.0.0",
      },
    });
    cachedSecretKey = secretKey;
  }

  return cachedClient;
};

const getStripeWebhookSecret = () => {
  const { webhookSecret } = getStripeConfig();
  if (!webhookSecret) {
    throw createStripeConfigError(
      "Stripe webhook verification is not configured on this server.",
      "STRIPE_WEBHOOK_NOT_CONFIGURED"
    );
  }
  return webhookSecret;
};

/**
 * Verifies the raw webhook payload against the Stripe-Signature header.
 */
const constructWebhookEvent = (rawBody, signatureHeader) => {
  if (!signatureHeader || typeof signatureHeader !== "string") {
    const error = new Error("Missing Stripe-Signature header");
    error.statusCode = 400;
    error.code = "INVALID_WEBHOOK_SIGNATURE";
    throw error;
  }

  if (!Buffer.isBuffer(rawBody) && typeof rawBody !== "string") {
    const error = new Error(
      "Raw request body is required for Stripe webhook verification"
    );
    error.statusCode = 400;
    error.code = "INVALID_WEBHOOK_SIGNATURE";
    throw error;
  }

  const webhookSecret = getStripeWebhookSecret();
  const stripe = getStripeClient();

  try {
    return stripe.webhooks.constructEvent(rawBody, signatureHeader, webhookSecret);
  } catch (err) {
    const error = new Error("Invalid Stripe webhook signature");
    error.statusCode = 400;
    error.code = "INVALID_WEBHOOK_SIGNATURE";
    throw error;
  }
};

module.exports = {
  getStripeClient,
  getStripeWebhookSecret,
  constructWebhookEvent,
  STRIPE_API_VERSION: Stripe.API_VERSION,
};
