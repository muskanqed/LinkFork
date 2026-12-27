const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

require("dotenv").config();
const prisma = require("../src/config/db");
const app = require("../src/app");

const shouldRunDbTests = process.env.RUN_DB_TESTS === "1";

describe("LinkFork Billing Real MongoDB Integration", { skip: !shouldRunDbTests }, () => {
  let server;
  let baseUrl;
  const createdUserIds = [];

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
    return { status: res.status, headers: res.headers, body: json };
  };

  const extractCookie = (res) => {
    const setCookie = res.headers.get("set-cookie");
    assert.ok(setCookie, "Expected Set-Cookie header");
    return setCookie.split(";")[0];
  };

  before(async () => {
    process.env.NODE_ENV = "test";
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      const urls = await prisma.url.findMany({
        where: { userId: { in: createdUserIds } },
        select: { id: true },
      });
      const urlIds = urls.map((u) => u.id);
      if (urlIds.length > 0) {
        await prisma.click.deleteMany({ where: { urlId: { in: urlIds } } });
        await prisma.url.deleteMany({ where: { id: { in: urlIds } } });
      }
      await prisma.billingEvent.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.subscription.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await prisma.$disconnect();
    await new Promise((resolve) => server.close(resolve));
  });

  it("verifies full signup, Free entitlement, Pro trial, analytics gate, usage, cancel, history, and BillingEvent uniqueness in MongoDB", async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    // 1. Signup two users without stripeCustomerId
    const s1 = await request("/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        name: "Billing Test One",
        email: `billing-test-1-${suffix}@example.com`,
        password: "Password123!",
      }),
    });
    assert.equal(s1.status, 201);
    createdUserIds.push(s1.body.data.user.id);
    const cookie1 = extractCookie(s1);

    const s2 = await request("/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        name: "Billing Test Two",
        email: `billing-test-2-${suffix}@example.com`,
        password: "Password123!",
      }),
    });
    assert.equal(s2.status, 201);
    createdUserIds.push(s2.body.data.user.id);

    // 2. Free user defaults
    const freeSub = await request("/billing/subscription", {
      headers: { Cookie: cookie1 },
    });
    assert.equal(freeSub.status, 200);
    assert.equal(freeSub.body.data.plan, "FREE");
    assert.equal(freeSub.body.data.status, "FREE");

    const geoBlocked = await request("/analytics/geography", {
      headers: { Cookie: cookie1 },
    });
    assert.equal(geoBlocked.status, 403);

    // 3. Create URL and check usage
    const urlRes = await request("/urls/createUrl", {
      method: "POST",
      headers: { Cookie: cookie1 },
      body: JSON.stringify({ originalUrl: "https://example.com/db-test" }),
    });
    assert.equal(urlRes.status, 201);

    const usageBefore = await request("/billing/usage", {
      headers: { Cookie: cookie1 },
    });
    assert.equal(usageBefore.status, 200);
    assert.equal(usageBefore.body.data.urls.used, 1);

    // 4. Start Pro trial in dev mode
    const trialRes = await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie1 },
      body: JSON.stringify({ plan: "PRO", billingInterval: "MONTHLY" }),
    });
    assert.equal(trialRes.status, 201);
    const subId = trialRes.body.data.subscription.id;

    // 5. Geographic analytics now allowed
    const geoAllowed = await request("/analytics/geography", {
      headers: { Cookie: cookie1 },
    });
    assert.equal(geoAllowed.status, 200);
    assert.deepEqual(geoAllowed.body.data, []);

    // 6. Cancel immediately and verify access revoked
    const cancelRes = await request("/billing/subscription/cancel", {
      method: "POST",
      headers: { Cookie: cookie1 },
      body: JSON.stringify({ immediate: true }),
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data.subscription.status, "CANCELED");

    const geoRevoked = await request("/analytics/geography", {
      headers: { Cookie: cookie1 },
    });
    assert.equal(geoRevoked.status, 403);

    // 7. History pagination
    const histRes = await request("/billing/subscription/history?page=1&limit=10", {
      headers: { Cookie: cookie1 },
    });
    assert.equal(histRes.status, 200);
    assert.equal(histRes.body.data.subscriptions.length, 1);
    assert.equal(histRes.body.data.pagination.totalItems, 1);

    // 8. BillingEvent unique (provider, providerEventId) constraint
    const eventId = `evt_test_${suffix}`;
    await prisma.billingEvent.create({
      data: {
        userId: s1.body.data.user.id,
        subscriptionId: subId,
        provider: "stripe",
        providerEventId: eventId,
        eventType: "customer.subscription.created",
      },
    });
    await assert.rejects(
      () =>
        prisma.billingEvent.create({
          data: {
            userId: s1.body.data.user.id,
            subscriptionId: subId,
            provider: "stripe",
            providerEventId: eventId,
            eventType: "customer.subscription.created",
          },
        }),
      (err) => err.code === "P2002"
    );
  });
});
