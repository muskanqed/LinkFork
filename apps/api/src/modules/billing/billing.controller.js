const billingService = require("./billing.service");

const handleControllerError = (res, error, fallbackMessage) => {
  console.error(error);

  const statusCode = error.statusCode || 500;
  const response = {
    success: false,
    message: error.statusCode ? error.message : fallbackMessage,
  };

  if (error.code) {
    response.code = error.code;
  }

  if (error.meta) {
    Object.assign(response, error.meta);
  }

  if (error.details) {
    response.errors = error.details;
  }

  return res.status(statusCode).json(response);
};

const getPlans = async (req, res) => {
  try {
    const plans = billingService.getPlans();

    return res.status(200).json({
      success: true,
      data: plans,
    });
  } catch (error) {
    return handleControllerError(res, error, "Failed to fetch billing plans");
  }
};

const getSubscription = async (req, res) => {
  try {
    const subscription = await billingService.getCurrentSubscription(
      req.userId
    );

    return res.status(200).json({
      success: true,
      data: subscription,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Failed to fetch current subscription"
    );
  }
};

const getSubscriptionHistory = async (req, res) => {
  try {
    const history = await billingService.getSubscriptionHistory(
      req.userId,
      req.query
    );

    return res.status(200).json({
      success: true,
      data: history,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Failed to fetch subscription history"
    );
  }
};

const createCheckoutSession = async (req, res) => {
  try {
    const session = await billingService.createCheckoutSession(
      req.userId,
      req.body
    );

    return res.status(201).json({
      success: true,
      message: "Stripe Checkout session created",
      data: session,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Failed to create Stripe Checkout session"
    );
  }
};

const activateSubscription = async (req, res) => {
  try {
    const result = await billingService.activateDevSubscription(
      req.userId,
      req.body
    );

    return res.status(201).json({
      success: true,
      message: "Development trial subscription activated",
      data: result,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Failed to activate development subscription"
    );
  }
};

const cancelSubscription = async (req, res) => {
  try {
    const result = await billingService.cancelSubscription(
      req.userId,
      req.body
    );

    return res.status(200).json({
      success: true,
      message:
        result.cancellationType === "immediate"
          ? "Subscription canceled immediately"
          : "Subscription scheduled for cancellation at period end",
      data: result,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Failed to cancel subscription"
    );
  }
};

const reactivateSubscription = async (req, res) => {
  try {
    const result = await billingService.reactivateSubscription(req.userId);

    return res.status(200).json({
      success: true,
      message: "Subscription reactivated successfully",
      data: result,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Failed to reactivate subscription"
    );
  }
};

const handleWebhook = async (req, res) => {
  try {
    const signatureHeader = req.headers["stripe-signature"];
    const result = await billingService.handleStripeWebhook(
      req.body,
      signatureHeader
    );

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Failed to process Stripe webhook"
    );
  }
};

const getUsage = async (req, res) => {
  try {
    const usage = await billingService.getUsage(req.userId);

    return res.status(200).json({
      success: true,
      data: usage,
    });
  } catch (error) {
    return handleControllerError(res, error, "Failed to fetch billing usage");
  }
};

const getEntitlements = async (req, res) => {
  try {
    const entitlements = await billingService.getEntitlements(req.userId);

    return res.status(200).json({
      success: true,
      data: entitlements,
    });
  } catch (error) {
    return handleControllerError(
      res,
      error,
      "Failed to fetch user entitlements"
    );
  }
};

module.exports = {
  getPlans,
  getSubscription,
  getSubscriptionHistory,
  createCheckoutSession,
  activateSubscription,
  cancelSubscription,
  reactivateSubscription,
  handleWebhook,
  getUsage,
  getEntitlements,
};
