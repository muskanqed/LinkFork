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

const isProduction = () => process.env.NODE_ENV === "production";

const normalizeOrigin = (value) => {
  if (typeof value !== "string") {
    return "";
  }
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "*") {
    return "";
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    return parsed.origin;
  } catch {
    return "";
  }
};

const isLocalhostOrigin = (origin) => {
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
};

const getAllowedOrigins = () => {
  const origins = new Set();
  const prod = isProduction();

  const addOrigin = (raw) => {
    const normalized = normalizeOrigin(raw);
    if (!normalized) {
      return;
    }
    if (prod && isLocalhostOrigin(normalized)) {
      return;
    }
    origins.add(normalized);
  };

  addOrigin(process.env.FRONTEND_URL);
  addOrigin(process.env.CLIENT_URL);

  const extraOrigins = process.env.CORS_ORIGINS || "";
  for (const item of extraOrigins.split(",")) {
    addOrigin(item);
  }

  if (!prod) {
    origins.add("http://localhost:3000");
    origins.add("http://127.0.0.1:3000");
  }

  return origins;
};

const corsOptions = {
  origin(origin, callback) {
    // Allow non-browser / server-to-server requests without an Origin header (e.g. Stripe webhooks, curl)
    if (!origin) {
      return callback(null, true);
    }

    const normalized = normalizeOrigin(origin);
    if (!normalized) {
      return callback(null, false);
    }

    const prod = isProduction();
    if (!prod && isLocalhostOrigin(normalized)) {
      return callback(null, true);
    }

    const allowedOrigins = getAllowedOrigins();
    if (allowedOrigins.has(normalized)) {
      return callback(null, true);
    }

    return callback(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

app.use(cors(corsOptions));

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
