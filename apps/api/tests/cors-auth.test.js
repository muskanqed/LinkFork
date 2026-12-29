const { describe, it, before, after, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret";
process.env.NODE_ENV = "test";

const app = require("../src/app");
const authService = require("../src/modules/auth/auth.service");
const analyticsService = require("../src/modules/analytics/analytics.service");

const PROD_ORIGIN = "https://link-fork.vercel.app";
const EVIL_ORIGIN = "https://evil.example.com";
const SPOOF_ORIGIN = "https://link-fork.vercel.app.evil.com";

const getSetCookies = (res) => {
  if (typeof res.headers.getSetCookie === "function") {
    return res.headers.getSetCookie();
  }
  const single = res.headers.get("set-cookie");
  return single ? [single] : [];
};

describe("Production CORS & HTTP-Only Cookie Authentication", () => {
  let server;
  let baseUrl;
  let savedEnv;

  before(async () => {
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    savedEnv = {
      NODE_ENV: process.env.NODE_ENV,
      FRONTEND_URL: process.env.FRONTEND_URL,
      CLIENT_URL: process.env.CLIENT_URL,
      CORS_ORIGINS: process.env.CORS_ORIGINS,
      STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
      JWT_SECRET: process.env.JWT_SECRET,
    };
    delete process.env.FRONTEND_URL;
    delete process.env.CLIENT_URL;
    delete process.env.CORS_ORIGINS;
    process.env.JWT_SECRET = "test-jwt-secret";
  });

  afterEach(() => {
    mock.restoreAll();
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  describe("CORS policy", () => {
    it("allows configured FRONTEND_URL (including trailing slash normalization) with credentials", async () => {
      process.env.NODE_ENV = "production";
      process.env.FRONTEND_URL = `${PROD_ORIGIN}/`;

      const res = await fetch(`${baseUrl}/billing/plans`, {
        headers: { Origin: PROD_ORIGIN },
      });

      assert.equal(res.status, 200);
      assert.equal(res.headers.get("access-control-allow-origin"), PROD_ORIGIN);
      assert.equal(res.headers.get("access-control-allow-credentials"), "true");
      assert.match(res.headers.get("vary") || "", /origin/i);
    });

    it("handles OPTIONS preflight requests for configured FRONTEND_URL", async () => {
      process.env.NODE_ENV = "production";
      process.env.FRONTEND_URL = PROD_ORIGIN;

      const res = await fetch(`${baseUrl}/urls/createUrl`, {
        method: "OPTIONS",
        headers: {
          Origin: PROD_ORIGIN,
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "Content-Type",
        },
      });

      assert.equal(res.status, 204);
      assert.equal(res.headers.get("access-control-allow-origin"), PROD_ORIGIN);
      assert.equal(res.headers.get("access-control-allow-credentials"), "true");
      assert.match(res.headers.get("access-control-allow-methods") || "", /POST/);
      assert.match(res.headers.get("access-control-allow-methods") || "", /DELETE/);
      assert.match(res.headers.get("access-control-allow-methods") || "", /OPTIONS/);
      assert.match(res.headers.get("access-control-allow-headers") || "", /Content-Type/i);
    });

    it("rejects unapproved, spoofed, and null origins in production", async () => {
      process.env.NODE_ENV = "production";
      process.env.FRONTEND_URL = PROD_ORIGIN;

      for (const badOrigin of [EVIL_ORIGIN, SPOOF_ORIGIN, "null", "http://localhost:3000"]) {
        const res = await fetch(`${baseUrl}/billing/plans`, {
          headers: { Origin: badOrigin },
        });
        assert.equal(
          res.headers.get("access-control-allow-origin"),
          null,
          `Expected no ACAO header for origin ${badOrigin}`
        );

        const preflight = await fetch(`${baseUrl}/auth/login`, {
          method: "OPTIONS",
          headers: {
            Origin: badOrigin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
          },
        });
        assert.equal(
          preflight.headers.get("access-control-allow-origin"),
          null,
          `Expected no ACAO header on preflight for origin ${badOrigin}`
        );
      }
    });

    it("never allows wildcard '*' origin with credentials", async () => {
      process.env.NODE_ENV = "production";
      process.env.FRONTEND_URL = "*";
      process.env.CORS_ORIGINS = "*";

      const res = await fetch(`${baseUrl}/billing/plans`, {
        headers: { Origin: EVIL_ORIGIN },
      });

      assert.equal(res.headers.get("access-control-allow-origin"), null);
    });

    it("rejects localhost in production even if accidentally present in env vars", async () => {
      process.env.NODE_ENV = "production";
      process.env.FRONTEND_URL = "http://localhost:3000";
      process.env.CLIENT_URL = "http://127.0.0.1:3000";

      const res = await fetch(`${baseUrl}/billing/plans`, {
        headers: { Origin: "http://localhost:3000" },
      });

      assert.equal(res.headers.get("access-control-allow-origin"), null);
    });

    it("allows localhost origins in development", async () => {
      process.env.NODE_ENV = "development";

      for (const devOrigin of ["http://localhost:3000", "http://localhost:3001", "http://127.0.0.1:3000"]) {
        const res = await fetch(`${baseUrl}/billing/plans`, {
          headers: { Origin: devOrigin },
        });
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("access-control-allow-origin"), devOrigin);
        assert.equal(res.headers.get("access-control-allow-credentials"), "true");
      }
    });

    it("allows requests without an Origin header (non-browser / webhooks)", async () => {
      process.env.NODE_ENV = "production";
      process.env.FRONTEND_URL = PROD_ORIGIN;

      const res = await fetch(`${baseUrl}/billing/plans`);
      assert.equal(res.status, 200);
    });
  });

  describe("Authentication cookies and session handling", () => {
    const fakeUser = { id: "user-1", name: "Alice", email: "alice@example.com" };

    it("signup and login set HTTP-only production cookies without exposing JWT in JSON", async () => {
      process.env.NODE_ENV = "production";
      process.env.FRONTEND_URL = PROD_ORIGIN;
      const fakeToken = jwt.sign({ userId: fakeUser.id }, process.env.JWT_SECRET, { expiresIn: "7d" });

      mock.method(authService, "signup", async () => ({ user: fakeUser, token: fakeToken }));
      mock.method(authService, "login", async () => ({ user: fakeUser, token: fakeToken }));

      for (const endpoint of ["/auth/signup", "/auth/login"]) {
        const res = await fetch(`${baseUrl}${endpoint}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: PROD_ORIGIN,
          },
          body: JSON.stringify({
            name: fakeUser.name,
            email: fakeUser.email,
            password: "password123",
          }),
        });

        const body = await res.json();
        const setCookie = getSetCookies(res).find((c) => c.startsWith("token="));
        assert.ok(setCookie, `Expected token Set-Cookie for ${endpoint}`);
        assert.match(setCookie, /;\s*HttpOnly/i);
        assert.match(setCookie, /;\s*Secure/i);
        assert.match(setCookie, /;\s*SameSite=None/i);
        assert.match(setCookie, /;\s*Path=\//i);
        assert.equal(body.token, undefined);
        assert.equal(body.data?.token, undefined);
        assert.equal(res.headers.get("access-control-allow-origin"), PROD_ORIGIN);
        assert.equal(res.headers.get("access-control-allow-credentials"), "true");
      }
    });

    it("login sets HttpOnly, SameSite=Lax, non-Secure cookie in development", async () => {
      process.env.NODE_ENV = "development";
      const fakeToken = jwt.sign({ userId: fakeUser.id }, process.env.JWT_SECRET, { expiresIn: "7d" });
      mock.method(authService, "login", async () => ({ user: fakeUser, token: fakeToken }));

      const res = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ email: fakeUser.email, password: "password123" }),
      });

      const setCookie = getSetCookies(res).find((c) => c.startsWith("token="));
      assert.ok(setCookie);
      assert.match(setCookie, /;\s*HttpOnly/i);
      assert.match(setCookie, /;\s*SameSite=Lax/i);
      assert.match(setCookie, /;\s*Path=\//i);
      assert.doesNotMatch(setCookie, /;\s*Secure/i);
    });

    it("logout clears the token cookie with matching production and development attributes", async () => {
      process.env.NODE_ENV = "production";
      const prodRes = await fetch(`${baseUrl}/auth/logout`, { method: "POST" });
      const prodCookie = getSetCookies(prodRes).find((c) => c.startsWith("token="));
      assert.equal(prodRes.status, 200);
      assert.ok(prodCookie);
      assert.match(prodCookie, /^token=;/);
      assert.match(prodCookie, /;\s*HttpOnly/i);
      assert.match(prodCookie, /;\s*Secure/i);
      assert.match(prodCookie, /;\s*SameSite=None/i);
      assert.match(prodCookie, /;\s*Path=\//i);
      assert.match(prodCookie, /Expires=Thu, 01 Jan 1970/i);

      process.env.NODE_ENV = "development";
      const devRes = await fetch(`${baseUrl}/auth/logout`, { method: "POST" });
      const devCookie = getSetCookies(devRes).find((c) => c.startsWith("token="));
      assert.equal(devRes.status, 200);
      assert.ok(devCookie);
      assert.match(devCookie, /^token=;/);
      assert.match(devCookie, /;\s*HttpOnly/i);
      assert.match(devCookie, /;\s*SameSite=Lax/i);
      assert.match(devCookie, /;\s*Path=\//i);
      assert.doesNotMatch(devCookie, /;\s*Secure/i);
    });

    it("accepts valid cookie on /auth/me and protected routes, rejects missing and expired cookies", async () => {
      const validToken = jwt.sign({ userId: fakeUser.id }, process.env.JWT_SECRET, { expiresIn: "1h" });
      const expiredToken = jwt.sign({ userId: fakeUser.id }, process.env.JWT_SECRET, { expiresIn: -10 });

      mock.method(authService, "getMe", async (userId) => {
        assert.equal(userId, fakeUser.id);
        return fakeUser;
      });
      mock.method(analyticsService, "getGeographicAnalytics", async (userId) => {
        assert.equal(userId, fakeUser.id);
        return [{ country: "United States", countryCode: "US", clicks: 5 }];
      });

      const okMe = await fetch(`${baseUrl}/auth/me`, {
        headers: { Cookie: `token=${validToken}` },
      });
      assert.equal(okMe.status, 200);
      assert.deepEqual((await okMe.json()).data, fakeUser);

      const okAnalytics = await fetch(`${baseUrl}/analytics/geography`, {
        headers: { Cookie: `token=${validToken}` },
      });
      assert.equal(okAnalytics.status, 200);

      const unauth = await fetch(`${baseUrl}/auth/me`);
      assert.equal(unauth.status, 401);

      const expired = await fetch(`${baseUrl}/auth/me`, {
        headers: { Cookie: `token=${expiredToken}` },
      });
      assert.equal(expired.status, 401);
      assert.equal((await expired.json()).message, "Invalid or expired token");
    });
  });

  describe("Stripe webhook raw body ordering", () => {
    it("preserves raw body parsing and rejects invalid webhook signature", async () => {
      process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret";

      const res = await fetch(`${baseUrl}/billing/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "stripe-signature": "t=1700000000,v1=invalid",
        },
        body: JSON.stringify({ id: "evt_test", type: "invoice.paid" }),
      });

      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.success, false);
    });
  });
});
