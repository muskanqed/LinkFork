const clickRepository = require("./click.repository.js");
const billingService = require("../billing/billing.service");

const recordClicks = async (urlId, location = {}) => {
    return clickRepository.createClick({
        urlId,
        ...location
    });
};

const getClicksByUrlId = async (userId) => {
    await billingService.assertFeatureAccess(userId, "basicAnalytics");
    return clickRepository.getClicksByUrlId(userId);
};

const getAllUserClicks = async (userId) => {
    await billingService.assertFeatureAccess(userId, "basicAnalytics");
    return clickRepository.getAllUserClicks(userId);
}

module.exports = {
    recordClicks,
    getClicksByUrlId,
    getAllUserClicks
}