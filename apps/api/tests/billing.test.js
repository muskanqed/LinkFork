const { describe, it, before, after, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret";
process.env.NODE_ENV = "test";
process.env.BILLING_FREE_MAX_URLS = "2";
process.env.BILLING_FREE_MONTHLY_CLICKS = "3";
process.env.BILLING_PRO_MAX_URLS = "10";
process.env.BILLING_PRO_MONTHLY_CLICKS = "50";
process.env.BILLING_BUSINESS_MAX_URLS = "100";
process.env.BILLING_BUSINESS_MONTHLY_CLICKS = "500";

const app = require("../src/app");
const billingRepository = require("../src/modules/billing/billing.repository");
const billingService = require("../src/modules/billing/billing.service");
const urlRepository = require("../src/modules/url/url.repository");
const analyticsRepository = require("../src/modules/analytics/analytics.repository");
const redirectRepository = require("../src/modules/redirect/redirect.repository");
const clickRepository = require("../src/modules/clicks/click.repository");
const geoIPService = require("../src/modules/geoip/geoip.service");

const makeAuthCookie = (userId) => {
  const token = jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "1h" });
  return `token=${token}`;
};

describe("LinkFork Billing Backend APIs & Entitlements", () => {
  let server;
  let baseUrl;
  let store;

  const resetStore = () => {
    store = {
      users: new Map([
        ["user-1", { id: "user-1", stripeCustomerId: null }],
        ["user-2", { id: "user-2", stripeCustomerId: null }],
      ]),
      subscriptions: [],
      urls: [],
      clicks: [],
      seq: 1,
    };
  };

  const request = async (path, options = {}) => {
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const res = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers,
      redirect: "manual",
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, headers: res.headers, body: json, text };
  };

  before(async () => {
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    resetStore();
    process.env.NODE_ENV = "test";
    delete process.env.ALLOW_DEV_BILLING;

    mock.method(billingRepository, "findUserById", async (userId) => {
      return store.users.get(userId) || null;
    });

    mock.method(billingRepository, "findLatestSubscriptionByUserId", async (userId) => {
      const list = store.subscriptions
        .filter((s) => s.userId === userId)
        .sort((a, b) => b.createdAt - a.createdAt);
      return list[0] ? { ...list[0] } : null;
    });

    mock.method(
      billingRepository,
      "findActiveOrTrialingSubscriptionByUserId",
      async (userId) => {
        const list = store.subscriptions
          .filter(
            (s) =>
              s.userId === userId &&
              (s.status === "TRIALING" || s.status === "ACTIVE")
          )
          .sort((a, b) => b.createdAt - a.createdAt);
        return list[0] ? { ...list[0] } : null;
      }
    );

    mock.method(
      billingRepository,
      "findSubscriptionHistoryPaginated",
      async (userId, skip, limit) => {
        return store.subscriptions
          .filter((s) => s.userId === userId)
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(skip, skip + limit)
          .map((s) => ({ ...s }));
      }
    );

    mock.method(billingRepository, "countSubscriptionsByUserId", async (userId) => {
      return store.subscriptions.filter((s) => s.userId === userId).length;
    });

    mock.method(billingRepository, "createSubscription", async (data) => {
      const now = new Date(Date.now() + store.seq);
      const record = {
        id: `sub-${store.seq++}`,
        userId: data.userId,
        plan: data.plan,
        billingInterval: data.billingInterval,
        status: data.status,
        trialStart: data.trialStart ?? null,
        trialEnd: data.trialEnd ?? null,
        currentPeriodStart: data.currentPeriodStart,
        currentPeriodEnd: data.currentPeriodEnd,
        cancelAtPeriodEnd: data.cancelAtPeriodEnd ?? false,
        canceledAt: data.canceledAt ?? null,
        endedAt: data.endedAt ?? null,
        isDevelopmentOnly: data.isDevelopmentOnly ?? false,
        createdAt: now,
        updatedAt: now,
      };
      store.subscriptions.push(record);
      return { ...record };
    });

    mock.method(billingRepository, "updateSubscriptionById", async (id, data) => {
      const idx = store.subscriptions.findIndex((s) => s.id === id);
      if (idx === -1) {
        throw new Error("Subscription not found");
      }
      store.subscriptions[idx] = {
        ...store.subscriptions[idx],
        ...data,
        updatedAt: new Date(),
      };
      return { ...store.subscriptions[idx] };
    });

    mock.method(billingRepository, "getUserUrlIds", async (userId) => {
      return store.urls.filter((u) => u.userId === userId).map((u) => u.id);
    });

    mock.method(
      billingRepository,
      "countMonthlyClicksByUrlIds",
      async (urlIds, monthStart, monthEnd) => {
        return store.clicks.filter(
          (c) =>
            urlIds.includes(c.urlId) &&
            c.createdAt >= monthStart &&
            c.createdAt < monthEnd
        ).length;
      }
    );

    mock.method(urlRepository, "createUrl", async (data) => {
      const record = {
        id: `url-${store.seq++}`,
        userId: data.userId,
        originalUrl: data.originalUrl,
        shortCode: data.shortCode,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      store.urls.push(record);
      const { userId, ...publicUrl } = record;
      return publicUrl;
    });

    mock.method(analyticsRepository, "getGeographicClicksByUserId", async () => {
      return [{ country: "United States", countryCode: "US", clicks: 5 }];
    });

    mock.method(redirectRepository, "findByShortCode", async (shortCode) => {
      const found = store.urls.find((u) => u.shortCode === shortCode);
      return found
        ? { id: found.id, userId: found.userId, originalUrl: found.originalUrl }
        : null;
    });

    mock.method(geoIPService, "lookupLocation", async () => ({
      country: "United States",
      countryCode: "US",
      region: "California",
      city: "San Francisco",
    }));

    mock.method(clickRepository, "createClick", async (data) => {
      const click = {
        id: `click-${store.seq++}`,
        urlId: data.urlId,
        createdAt: new Date(),
      };
      store.clicks.push(click);
      return click;
    });
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it("1. Plans API returns FREE, PRO, and BUSINESS plans with pricing placeholders and trial info", async () => {
    const res = await request("/billing/plans");
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.length, 3);

    const ids = res.body.data.map((p) => p.id);
    assert.deepEqual(ids, ["FREE", "PRO", "BUSINESS"]);

    const free = res.body.data[0];
    assert.equal(free.trial.eligible, false);
    assert.equal(free.features.geographicAnalytics, false);

    const pro = res.body.data[1];
    assert.equal(pro.trial.eligible, true);
    assert.equal(pro.trial.durationDays, 7);
    assert.equal(pro.features.geographicAnalytics, true);
    assert.equal(pro.features.advancedAnalytics, true);
    assert.equal(pro.pricing.isPlaceholder, true);

    const business = res.body.data[2];
    assert.equal(business.trial.eligible, true);
    assert.equal(business.trial.durationDays, 7);
    assert.equal(business.features.customDomains, true);
    assert.equal(business.features.apiAccess, true);
  });

  it("2. Requires authentication on user-specific billing endpoints and grants Free entitlements to new users", async () => {
    const unauth = await request("/billing/subscription");
    assert.equal(unauth.status, 401);

    const cookie = makeAuthCookie("user-1");

    const subRes = await request("/billing/subscription", {
      headers: { Cookie: cookie },
    });
    assert.equal(subRes.status, 200);
    assert.equal(subRes.body.data.plan, "FREE");
    assert.equal(subRes.body.data.status, "FREE");
    assert.equal(subRes.body.data.hasPaidAccess, false);
    assert.equal(subRes.body.data.id, null);

    const entRes = await request("/billing/entitlements", {
      headers: { Cookie: cookie },
    });
    assert.equal(entRes.status, 200);
    assert.equal(entRes.body.data.plan, "FREE");
    assert.equal(entRes.body.data.status, "FREE");
    assert.equal(entRes.body.data.features.geographicAnalytics, false);
    assert.equal(entRes.body.data.limits.maxUrls, 2);

    const usageRes = await request("/billing/usage", {
      headers: { Cookie: cookie },
    });
    assert.equal(usageRes.status, 200);
    assert.equal(usageRes.body.data.urls.used, 0);
    assert.equal(usageRes.body.data.urls.limit, 2);
    assert.equal(usageRes.body.data.urls.remaining, 2);
  });

  it("3 & 5. User can start a Pro trial in dev mode with accurate 7-day trial expiration", async () => {
    const cookie = makeAuthCookie("user-1");
    const res = await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "PRO", billingInterval: "MONTHLY" }),
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.data.mode, "development-only");
    const sub = res.body.data.subscription;
    assert.equal(sub.plan, "PRO");
    assert.equal(sub.billingInterval, "MONTHLY");
    assert.equal(sub.status, "TRIALING");
    assert.equal(sub.isDevelopmentOnly, true);

    const startMs = new Date(sub.trialStart).getTime();
    const endMs = new Date(sub.trialEnd).getTime();
    assert.equal(endMs - startMs, 7 * 24 * 60 * 60 * 1000);
    assert.equal(sub.currentPeriodEnd, sub.trialEnd);
  });

  it("4. User can start a Business annual trial in development mode and invalid payloads are rejected", async () => {
    const cookie = makeAuthCookie("user-1");

    const invalidPlan = await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "FREE", billingInterval: "MONTHLY" }),
    });
    assert.equal(invalidPlan.status, 400);

    const arbitraryStatus = await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({
        plan: "BUSINESS",
        billingInterval: "ANNUAL",
        status: "ACTIVE",
      }),
    });
    assert.equal(arbitraryStatus.status, 400);

    const res = await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "BUSINESS", billingInterval: "ANNUAL" }),
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.subscription.plan, "BUSINESS");
    assert.equal(res.body.data.subscription.billingInterval, "ANNUAL");
    assert.equal(res.body.data.subscription.status, "TRIALING");
  });

  it("6. Duplicate active or trialing subscription activation is prevented", async () => {
    const cookie = makeAuthCookie("user-1");

    const first = await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "PRO", billingInterval: "MONTHLY" }),
    });
    assert.equal(first.status, 201);

    const second = await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "BUSINESS", billingInterval: "ANNUAL" }),
    });
    assert.equal(second.status, 409);
  });

  it("7. Subscription history is user-scoped and paginated", async () => {
    const cookie1 = makeAuthCookie("user-1");
    const cookie2 = makeAuthCookie("user-2");

    // Seed 3 historical records for user-1 and 2 for user-2
    for (let i = 0; i < 3; i++) {
      await billingRepository.createSubscription({
        userId: "user-1",
        plan: "PRO",
        billingInterval: "MONTHLY",
        status: "EXPIRED",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(),
      });
    }
    for (let i = 0; i < 2; i++) {
      await billingRepository.createSubscription({
        userId: "user-2",
        plan: "BUSINESS",
        billingInterval: "ANNUAL",
        status: "ACTIVE",
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000),
      });
    }

    const res = await request("/billing/subscription/history?page=1&limit=10", {
      headers: { Cookie: cookie1 },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.subscriptions.length, 3);
    assert.equal(res.body.data.pagination.totalItems, 3);
    assert.equal(res.body.data.pagination.totalPages, 1);
    assert.ok(res.body.data.subscriptions.every((s) => s.userId === "user-1"));

    const res2 = await request("/billing/subscription/history?page=1&limit=10", {
      headers: { Cookie: cookie2 },
    });
    assert.equal(res2.status, 200);
    assert.equal(res2.body.data.subscriptions.length, 2);
    assert.ok(res2.body.data.subscriptions.every((s) => s.userId === "user-2"));

    const invalidLimit = await request("/billing/subscription/history?limit=7", {
      headers: { Cookie: cookie1 },
    });
    assert.equal(invalidLimit.status, 400);
  });

  it("8 & 11. Cancellation supports period-end and immediate cancellation and never retains unauthorized access", async () => {
    const cookie = makeAuthCookie("user-1");

    // No subscription -> 404
    const missing = await request("/billing/subscription/cancel", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({}),
    });
    assert.equal(missing.status, 404);

    // Start Pro trial
    await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "PRO", billingInterval: "MONTHLY" }),
    });

    // Cancel at period end
    const cancelPeriodEnd = await request("/billing/subscription/cancel", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ immediate: false }),
    });
    assert.equal(cancelPeriodEnd.status, 200);
    assert.equal(cancelPeriodEnd.body.data.subscription.cancelAtPeriodEnd, true);

    // Still has access before period end
    const entDuring = await request("/billing/entitlements", {
      headers: { Cookie: cookie },
    });
    assert.equal(entDuring.body.data.plan, "PRO");

    // Simulate period end elapsed -> access is revoked and status becomes CANCELED
    store.subscriptions[0].trialEnd = new Date(Date.now() - 1000);
    store.subscriptions[0].currentPeriodEnd = new Date(Date.now() - 1000);

    const entAfter = await request("/billing/entitlements", {
      headers: { Cookie: cookie },
    });
    assert.equal(entAfter.body.data.plan, "FREE");
    assert.equal(entAfter.body.data.features.geographicAnalytics, false);
    assert.equal(store.subscriptions[0].status, "CANCELED");

    // Start another trial, then cancel immediately
    await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "BUSINESS", billingInterval: "MONTHLY" }),
    });

    const cancelImm = await request("/billing/subscription/cancel", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ immediate: true }),
    });
    assert.equal(cancelImm.status, 200);
    assert.equal(cancelImm.body.data.subscription.status, "CANCELED");

    const entAfterImm = await request("/billing/entitlements", {
      headers: { Cookie: cookie },
    });
    assert.equal(entAfterImm.body.data.plan, "FREE");
    assert.equal(entAfterImm.body.data.features.geographicAnalytics, false);
  });

  it("9. URL limits are enforced per effective plan", async () => {
    const cookie = makeAuthCookie("user-1");

    // Free limit is 2
    const u1 = await request("/urls/createUrl", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ originalUrl: "https://example.com/1" }),
    });
    assert.equal(u1.status, 201);

    const u2 = await request("/urls/createUrl", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ originalUrl: "https://example.com/2" }),
    });
    assert.equal(u2.status, 201);

    const u3Blocked = await request("/urls/createUrl", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ originalUrl: "https://example.com/3" }),
    });
    assert.equal(u3Blocked.status, 403);

    // Upgrade to PRO trial -> limit increases to 10
    await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "PRO", billingInterval: "MONTHLY" }),
    });

    const u3Allowed = await request("/urls/createUrl", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ originalUrl: "https://example.com/3" }),
    });
    assert.equal(u3Allowed.status, 201);
  });

  it("10 & 11. Geographic analytics & monthly click limits are enforced and PAST_DUE / INCOMPLETE / EXPIRED do not grant paid access", async () => {
    const cookie = makeAuthCookie("user-1");

    // Free user blocked from geographic analytics
    const geoFree = await request("/analytics/geography", {
      headers: { Cookie: cookie },
    });
    assert.equal(geoFree.status, 403);

    // Pro trial user allowed
    await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "PRO", billingInterval: "MONTHLY" }),
    });

    const geoPro = await request("/analytics/geography", {
      headers: { Cookie: cookie },
    });
    assert.equal(geoPro.status, 200);
    assert.equal(geoPro.body.data[0].country, "United States");

    // PAST_DUE must not grant paid access
    store.subscriptions[0].status = "PAST_DUE";
    const geoPastDue = await request("/analytics/geography", {
      headers: { Cookie: cookie },
    });
    assert.equal(geoPastDue.status, 403);

    // INCOMPLETE must not grant paid access
    store.subscriptions[0].status = "INCOMPLETE";
    const geoIncomplete = await request("/analytics/geography", {
      headers: { Cookie: cookie },
    });
    assert.equal(geoIncomplete.status, 403);

    // Expired TRIALING must not grant paid access and should sync to EXPIRED
    store.subscriptions[0].status = "TRIALING";
    store.subscriptions[0].trialEnd = new Date(Date.now() - 5000);
    store.subscriptions[0].currentPeriodEnd = new Date(Date.now() - 5000);

    const geoExpired = await request("/analytics/geography", {
      headers: { Cookie: cookie },
    });
    assert.equal(geoExpired.status, 403);
    assert.equal(store.subscriptions[0].status, "EXPIRED");

    // Monthly click limit enforcement on redirect (Free limit = 3)
    const createdUrl = await request("/urls/createUrl", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ originalUrl: "https://example.org/target" }),
    });
    const shortCode = createdUrl.body.data.shortCode;

    for (let i = 0; i < 3; i++) {
      const redir = await request(`/${shortCode}`);
      assert.equal(redir.status, 302);
    }
    const redirBlocked = await request(`/${shortCode}`);
    assert.equal(redirBlocked.status, 403);
  });

  it("12. Production mode rejects development-only paid subscription activation", async () => {
    process.env.NODE_ENV = "production";
    process.env.ALLOW_DEV_BILLING = "true"; // Should still be ignored in production

    const cookie = makeAuthCookie("user-1");
    const res = await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "PRO", billingInterval: "MONTHLY" }),
    });

    assert.equal(res.status, 403);
    assert.equal(res.body.success, false);
  });

  it("evaluateSubscriptionAccess unit checks for 7-day trial boundary", () => {
    const now = new Date("2026-12-01T00:00:00.000Z");
    const sevenDaysLater = new Date("2026-12-08T00:00:00.000Z");
    const sub = {
      id: "sub-1",
      plan: "PRO",
      status: "TRIALING",
      trialStart: now,
      trialEnd: sevenDaysLater,
      currentPeriodStart: now,
      currentPeriodEnd: sevenDaysLater,
      cancelAtPeriodEnd: false,
    };

    const beforeEnd = billingService.evaluateSubscriptionAccess(
      sub,
      new Date("2026-12-07T23:59:59.999Z")
    );
    assert.equal(beforeEnd.hasPaidAccess, true);
    assert.equal(beforeEnd.effectivePlan, "PRO");

    const atExactEnd = billingService.evaluateSubscriptionAccess(sub, sevenDaysLater);
    assert.equal(atExactEnd.hasPaidAccess, false);
    assert.equal(atExactEnd.effectivePlan, "FREE");
    assert.equal(atExactEnd.effectiveStatus, "EXPIRED");
    assert.equal(atExactEnd.needsStatusSync, true);
  });
});
