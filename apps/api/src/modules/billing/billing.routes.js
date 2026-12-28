const express = require("express");
const authenticate = require("../middlewares/auth.middleware");
const {
  getPlans,
  getSubscription,
  getSubscriptionHistory,
  createCheckoutSession,
  activateSubscription,
  cancelSubscription,
  reactivateSubscription,
  getUsage,
  getEntitlements,
} = require("./billing.controller");

const router = express.Router();

router.get("/plans", getPlans);
router.get("/subscription", authenticate, getSubscription);
router.get("/subscription/history", authenticate, getSubscriptionHistory);
router.post("/checkout", authenticate, createCheckoutSession);
router.post("/subscription/cancel", authenticate, cancelSubscription);
router.post("/subscription/reactivate", authenticate, reactivateSubscription);
router.get("/usage", authenticate, getUsage);
router.get("/entitlements", authenticate, getEntitlements);

// Legacy pre-Stripe dev-only trial activation route (disabled in production and by default).
router.post("/subscription", authenticate, activateSubscription);

module.exports = router;
