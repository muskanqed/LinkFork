const billingService = require("../billing/billing.service");

const sendEntitlementError = (res, error, fallbackMessage) => {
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

  return res.status(error.statusCode || 500).json(response);
};

/**
 * Middleware factory enforcing access to a boolean plan feature flag.
 */
const requireFeature = (featureKey) => async (req, res, next) => {
  try {
    const entitlements = await billingService.assertFeatureAccess(
      req.userId,
      featureKey
    );
    req.entitlements = entitlements;
    next();
  } catch (error) {
    return sendEntitlementError(
      res,
      error,
      "Failed to verify plan entitlements"
    );
  }
};

/**
 * Middleware enforcing the user's URL creation limit before creating a URL.
 */
const requireUrlCreationAllowance = async (req, res, next) => {
  try {
    const entitlements = await billingService.assertCanCreateUrl(req.userId);
    req.entitlements = entitlements;
    next();
  } catch (error) {
    return sendEntitlementError(
      res,
      error,
      "Failed to verify URL limit entitlements"
    );
  }
};

module.exports = {
  requireFeature,
  requireUrlCreationAllowance,
};
