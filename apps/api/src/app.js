const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");

const authRoutes = require("./modules/auth/auth.routes");
const urlRoutes = require("./modules/url/url.routes");
const analyticsRoutes = require("./modules/analytics/analytics.routes");
const billingRoutes = require("./modules/billing/billing.routes");
const clickRoutes = require("./modules/clicks/click.routes");
const redirectRoutes = require("./modules/redirect/redirect.route");

const app = express();

app.use(cors());
app.use(express.json());
app.use(cookieParser());

app.use("/auth", authRoutes);
app.use("/urls", urlRoutes);
app.use("/analytics", analyticsRoutes);
app.use("/billing", billingRoutes);
app.use("/clicks", clickRoutes);
app.use("/", redirectRoutes);

app.use((err, req, res, next) => {
  console.error(err);

  if (err && err.type === "entity.parse.failed") {
    return res.status(400).json({
      success: false,
      message: "Invalid JSON payload",
    });
  }

  const statusCode = err?.statusCode || 500;
  return res.status(statusCode).json({
    success: false,
    message: err?.statusCode ? err.message : "Internal server error",
  });
});

module.exports = app;
