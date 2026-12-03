const express = require("express");
const authenticate = require("../middlewares/auth.middleware");
const {
  getPlans,
  getSubscription,
  getSubscriptionHistory,
  activateSubscription,
  cancelSubscription,
  getUsage,
  getEntitlements,
} = require("./billing.controller");

const router = express.Router();

router.get("/plans", getPlans);
router.get("/subscription", authenticate, getSubscription);
router.get("/subscription/history", authenticate, getSubscriptionHistory);
router.post("/subscription", authenticate, activateSubscription);
router.post("/subscription/cancel", authenticate, cancelSubscription);
router.get("/usage", authenticate, getUsage);
router.get("/entitlements", authenticate, getEntitlements);

module.exports = router;
