const analyticsService = require("./analytics.service");

/**
 * Handles GET /analytics/geography requests for the authenticated user.
 */
const getGeographicAnalytics = async (req, res) => {
  try {
    const geography = await analyticsService.getGeographicAnalytics(req.userId);

    return res.status(200).json({
      success: true,
      data: geography,
    });
  } catch (error) {
    console.error(error);

    const response = {
      success: false,
      message: error.statusCode
        ? error.message
        : "Failed to fetch geographic analytics",
    };

    if (error.code) {
      response.code = error.code;
    }

    if (error.meta) {
      Object.assign(response, error.meta);
    }

    return res.status(error.statusCode || 500).json(response);
  }
};

module.exports = {
  getGeographicAnalytics,
};
