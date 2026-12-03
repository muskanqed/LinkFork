const analyticsRepository = require("./analytics.repository");
const billingService = require("../billing/billing.service");

/**
 * Returns aggregated geographic click analytics for the authenticated user.
 */
const getGeographicAnalytics = async (userId) => {
  if (!userId) {
    const error = new Error("Authentication required");
    error.statusCode = 401;
    throw error;
  }

  await billingService.assertFeatureAccess(userId, "geographicAnalytics");

  const rows = await analyticsRepository.getGeographicClicksByUserId(userId);

  return rows
    .filter(
      (row) =>
        typeof row.country === "string" && row.country.trim().length > 0
    )
    .map((row) => ({
      country: row.country,
      countryCode: row.countryCode ?? null,
      clicks: Number(row.clicks) || 0,
    }));
};

module.exports = {
  getGeographicAnalytics,
};
