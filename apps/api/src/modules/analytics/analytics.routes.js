const express = require("express");
const authenticate = require("../middlewares/auth.middleware");
const { getGeographicAnalytics } = require("./analytics.controller");

const router = express.Router();

router.get("/geography", authenticate, getGeographicAnalytics);

module.exports = router;
