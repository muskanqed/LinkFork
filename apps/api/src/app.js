const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const prisma = require("./config/db")

const authRoutes = require("./modules/auth/auth.routes");
const urlRoutes = require("./modules/url/url.routes");
const analyticsRoutes = require("./modules/analytics/analytics.routes");
const billingRoutes = require("./modules/billing/billing.routes");
const billingController = require("./modules/billing/billing.controller");
const clickRoutes = require("./modules/clicks/click.routes");
const redirectRoutes = require("./modules/redirect/redirect.route");

const app = express();

app.use(cors());

// Stripe webhook must receive the exact raw request body for signature verification.
// Register before express.json() consumes or modifies the payload.
app.post(
  "/billing/webhook",
  express.raw({ type: "application/json" }),
  billingController.handleWebhook
);

app.use(express.json());
app.use(cookieParser());


app.get("/health", async (req, res) => {
  try {
    // Check whether MongoDB is reachable through Prisma.
    await prisma.$runCommandRaw({ ping: 1 });

    return res.status(200).json({
      success: true,
      status: "healthy",
      services: {
        api: "operational",
        database: "connected",
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Health check failed:", error.message);

    return res.status(503).json({
      success: false,
      status: "unhealthy",
      services: {
        api: "operational",
        database: "disconnected",
      },
      timestamp: new Date().toISOString(),
    });
  }
});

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
  const response = {
    success: false,
    message: err?.statusCode ? err.message : "Internal server error",
  };

  if (err?.code) {
    response.code = err.code;
  }

  if (err?.meta) {
    Object.assign(response, err.meta);
  }

  return res.status(statusCode).json(response);
});

module.exports = app;
