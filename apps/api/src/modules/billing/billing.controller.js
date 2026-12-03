const billingService = require("./billing.service");

const handleControllerError = (res, error, fallbackMessage) => {
  console.error(error);

  const statusCode = error.statusCode || 500;
  const response = {
    success: false,
    message: error.statusCode ? error.message : fallbackMessage,
  };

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
  activateSubscription,
  cancelSubscription,
  getUsage,
  getEntitlements,
};
