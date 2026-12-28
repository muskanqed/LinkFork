const { describe, it, before, after, beforeEach, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const jwt = require("jsonwebtoken");
const Stripe = require("stripe");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret";
process.env.NODE_ENV = "test";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BILLING_FREE_MAX_URLS = "2";
process.env.BILLING_FREE_MONTHLY_CLICKS = "3";
process.env.BILLING_PRO_MAX_URLS = "10";
process.env.BILLING_PRO_MONTHLY_CLICKS = "50";
process.env.BILLING_BUSINESS_MAX_URLS = "100";
process.env.BILLING_BUSINESS_MONTHLY_CLICKS = "500";

const TEST_STRIPE_SECRET = "sk_test_mock_key_for_unit_tests";
const TEST_WEBHOOK_SECRET = "whsec_test_mock_webhook_secret";
const TEST_PRICES = {
  PRO_MONTHLY: "price_test_pro_monthly",
  PRO_ANNUAL: "price_test_pro_annual",
  BUSINESS_MONTHLY: "price_test_business_monthly",
  BUSINESS_ANNUAL: "price_test_business_annual",
};

const app = require("../src/app");
const billingRepository = require("../src/modules/billing/billing.repository");
const billingService = require("../src/modules/billing/billing.service");
const stripeClient = require("../src/modules/billing/stripe.client");
const urlRepository = require("../src/modules/url/url.repository");
const analyticsRepository = require("../src/modules/analytics/analytics.repository");
const clickRepository = require("../src/modules/clicks/click.repository");
const redirectRepository = require("../src/modules/redirect/redirect.repository");
const geoIPService = require("../src/modules/geoip/geoip.service");

const makeAuthCookie = (userId) => {
  const token = jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "1h" });
  return `token=${token}`;
};

const signStripePayload = (event, secret = TEST_WEBHOOK_SECRET) => {
  const payload = JSON.stringify(event);
  const signature = Stripe.webhooks.generateTestHeaderString({
    payload,
    secret,
  });
  return { payload, signature };
};

const buildStripeSubscription = (overrides = {}) => {
  const nowSec = Math.floor(Date.now() / 1000);
  return {
    id: "sub_stripe_1",
    object: "subscription",
    customer: "cus_stripe_1",
    status: "active",
    created: nowSec - 60,
    cancel_at_period_end: false,
    canceled_at: null,
    ended_at: null,
    trial_start: null,
    trial_end: null,
    metadata: {
      userId: "user-1",
      plan: "PRO",
      billingInterval: "MONTHLY",
    },
    items: {
      data: [
        {
          id: "si_1",
          current_period_start: nowSec - 60,
          current_period_end: nowSec + 30 * 24 * 60 * 60,
          price: { id: TEST_PRICES.PRO_MONTHLY },
        },
      ],
    },
    ...overrides,
  };
};

describe("LinkFork Stripe Billing APIs & Subscription Enforcement", () => {
  let server;
  let baseUrl;
  let store;
  let stripeMockState;

  const configureStripeEnv = () => {
    process.env.STRIPE_SECRET_KEY = TEST_STRIPE_SECRET;
    process.env.STRIPE_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    process.env.STRIPE_PRO_MONTHLY_PRICE_ID = TEST_PRICES.PRO_MONTHLY;
    process.env.STRIPE_PRO_ANNUAL_PRICE_ID = TEST_PRICES.PRO_ANNUAL;
    process.env.STRIPE_BUSINESS_MONTHLY_PRICE_ID = TEST_PRICES.BUSINESS_MONTHLY;
    process.env.STRIPE_BUSINESS_ANNUAL_PRICE_ID = TEST_PRICES.BUSINESS_ANNUAL;
    process.env.CLIENT_URL = "http://localhost:3000";
    delete process.env.STRIPE_CHECKOUT_SUCCESS_URL;
    delete process.env.STRIPE_CHECKOUT_CANCEL_URL;
    delete process.env.STRIPE_TRIAL_DAYS;
  };

  const clearStripeEnv = () => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.STRIPE_PRO_MONTHLY_PRICE_ID;
    delete process.env.STRIPE_PRO_ANNUAL_PRICE_ID;
    delete process.env.STRIPE_BUSINESS_MONTHLY_PRICE_ID;
    delete process.env.STRIPE_BUSINESS_ANNUAL_PRICE_ID;
    delete process.env.STRIPE_CHECKOUT_SUCCESS_URL;
    delete process.env.STRIPE_CHECKOUT_CANCEL_URL;
    delete process.env.STRIPE_TRIAL_DAYS;
  };

  const resetStore = () => {
    store = {
      users: new Map([
        [
          "user-1",
          {
            id: "user-1",
            name: "User One",
            email: "user1@example.com",
            stripeCustomerId: null,
          },
        ],
        [
          "user-2",
          {
            id: "user-2",
            name: "User Two",
            email: "user2@example.com",
            stripeCustomerId: null,
          },
        ],
      ]),
      subscriptions: [],
      billingEvents: [],
      urls: [],
      clicks: [],
      seq: 1,
    };

    stripeMockState = {
      customersCreated: [],
      checkoutSessionsCreated: [],
      subscriptionsRetrieved: new Map(),
      subscriptionsUpdated: [],
      subscriptionsCanceled: [],
      customerCreateImpl: null,
      checkoutCreateImpl: null,
      subscriptionRetrieveImpl: null,
      subscriptionUpdateImpl: null,
      subscriptionCancelImpl: null,
    };
  };

  const createFakeStripeClient = () => {
    const realStripe = new Stripe(TEST_STRIPE_SECRET);
    return {
      webhooks: {
        constructEvent: (rawBody, sig, secret) =>
          realStripe.webhooks.constructEvent(rawBody, sig, secret),
      },
      customers: {
        create: async (params, opts) => {
          stripeMockState.customersCreated.push({ params, opts });
          if (stripeMockState.customerCreateImpl) {
            return stripeMockState.customerCreateImpl(params, opts);
          }
          return { id: `cus_stripe_${store.seq++}`, ...params };
        },
      },
      checkout: {
        sessions: {
          create: async (params) => {
            stripeMockState.checkoutSessionsCreated.push(params);
            if (stripeMockState.checkoutCreateImpl) {
              return stripeMockState.checkoutCreateImpl(params);
            }
            const id = `cs_test_${store.seq++}`;
            return {
              id,
              url: `https://checkout.stripe.com/c/pay/${id}`,
            };
          },
        },
      },
      subscriptions: {
        retrieve: async (id) => {
          if (stripeMockState.subscriptionRetrieveImpl) {
            return stripeMockState.subscriptionRetrieveImpl(id);
          }
          const sub = stripeMockState.subscriptionsRetrieved.get(id);
          if (!sub) {
            throw new Error(`Mock Stripe subscription not found: ${id}`);
          }
          return sub;
        },
        update: async (id, params) => {
          stripeMockState.subscriptionsUpdated.push({ id, params });
          if (stripeMockState.subscriptionUpdateImpl) {
            return stripeMockState.subscriptionUpdateImpl(id, params);
          }
          const current =
            stripeMockState.subscriptionsRetrieved.get(id) ||
            buildStripeSubscription({ id });
          const updated = {
            ...current,
            ...params,
            canceled_at: params.cancel_at_period_end
              ? Math.floor(Date.now() / 1000)
              : null,
          };
          stripeMockState.subscriptionsRetrieved.set(id, updated);
          return updated;
        },
        cancel: async (id) => {
          stripeMockState.subscriptionsCanceled.push({ id });
          if (stripeMockState.subscriptionCancelImpl) {
            return stripeMockState.subscriptionCancelImpl(id);
          }
          const current =
            stripeMockState.subscriptionsRetrieved.get(id) ||
            buildStripeSubscription({ id });
          const nowSec = Math.floor(Date.now() / 1000);
          const canceled = {
            ...current,
            status: "canceled",
            cancel_at_period_end: false,
            canceled_at: nowSec,
            ended_at: nowSec,
          };
          stripeMockState.subscriptionsRetrieved.set(id, canceled);
          return canceled;
        },
      },
    };
  };

  const request = async (path, options = {}) => {
    const headers = { ...(options.headers || {}) };
    if (options.rawBody !== undefined) {
      headers["Content-Type"] = headers["Content-Type"] || "application/json";
    } else if (options.body !== undefined && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const fetchOptions = {
      method: options.method || "GET",
      headers,
      redirect: "manual",
    };
    if (options.rawBody !== undefined) {
      fetchOptions.body = options.rawBody;
    } else if (options.body !== undefined) {
      fetchOptions.body = options.body;
    }
    const res = await fetch(`${baseUrl}${path}`, fetchOptions);
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, headers: res.headers, body: json, text };
  };

  const sendWebhook = async (event, signatureOverride = undefined, secret = TEST_WEBHOOK_SECRET) => {
    const { payload, signature } = signStripePayload(event, secret);
    const headers = { "Content-Type": "application/json" };
    if (signatureOverride !== null) {
      headers["stripe-signature"] = signatureOverride ?? signature;
    }
    return request("/billing/webhook", {
      method: "POST",
      headers,
      rawBody: payload,
    });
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
    configureStripeEnv();
    process.env.NODE_ENV = "test";
    delete process.env.ALLOW_DEV_BILLING;

    mock.method(billingRepository, "findUserById", async (userId) => {
      const user = store.users.get(userId);
      return user ? { ...user } : null;
    });

    mock.method(
      billingRepository,
      "findUserByStripeCustomerId",
      async (stripeCustomerId) => {
        for (const user of store.users.values()) {
          if (user.stripeCustomerId === stripeCustomerId) {
            return { ...user };
          }
        }
        return null;
      }
    );

    mock.method(
      billingRepository,
      "setUserStripeCustomerIdIfEmpty",
      async (userId, stripeCustomerId) => {
        const user = store.users.get(userId);
        if (user && !user.stripeCustomerId) {
          user.stripeCustomerId = stripeCustomerId;
        }
        return user ? { ...user } : null;
      }
    );

    const findLatest = async (userId) => {
      const list = store.subscriptions
        .filter((s) => s.userId === userId)
        .sort((a, b) => b.createdAt - a.createdAt);
      return list[0] ? { ...list[0] } : null;
    };

    const findActive = async (userId) => {
      const list = store.subscriptions
        .filter(
          (s) =>
            s.userId === userId &&
            (s.status === "TRIALING" || s.status === "ACTIVE")
        )
        .sort((a, b) => b.createdAt - a.createdAt);
      return list[0] ? { ...list[0] } : null;
    };

    mock.method(billingRepository, "findLatestSubscriptionByUserId", findLatest);
    mock.method(
      billingRepository,
      "findLatestSubscriptionInternalByUserId",
      findLatest
    );
    mock.method(
      billingRepository,
      "findActiveOrTrialingSubscriptionByUserId",
      findActive
    );
    mock.method(
      billingRepository,
      "findActiveOrTrialingSubscriptionInternalByUserId",
      findActive
    );

    mock.method(
      billingRepository,
      "findSubscriptionByStripeSubscriptionId",
      async (stripeSubscriptionId) => {
        const found = store.subscriptions
          .filter((s) => s.stripeSubscriptionId === stripeSubscriptionId)
          .sort((a, b) => b.createdAt - a.createdAt)[0];
        return found ? { ...found } : null;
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
          .map((s) => billingRepository.toPublicSubscription(s));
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
        stripeCustomerId: data.stripeCustomerId ?? null,
        stripeSubscriptionId: data.stripeSubscriptionId ?? null,
        stripePriceId: data.stripePriceId ?? null,
        lastStripeEventCreatedAt: data.lastStripeEventCreatedAt ?? null,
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

    mock.method(
      billingRepository,
      "findBillingEventByProviderEventId",
      async (provider, providerEventId) => {
        const found = store.billingEvents.find(
          (e) => e.provider === provider && e.providerEventId === providerEventId
        );
        return found ? { ...found } : null;
      }
    );

    mock.method(billingRepository, "createBillingEvent", async (data) => {
      const exists = store.billingEvents.some(
        (e) =>
          e.provider === data.provider &&
          e.providerEventId === data.providerEventId
      );
      if (exists) {
        const dup = new Error("Unique constraint failed");
        dup.code = "P2002";
        throw dup;
      }
      const record = {
        id: `evt_rec_${store.seq++}`,
        userId: data.userId ?? null,
        subscriptionId: data.subscriptionId ?? null,
        provider: data.provider,
        providerEventId: data.providerEventId,
        eventType: data.eventType,
        status: data.status || "PENDING",
        payload: data.payload ?? null,
        providerEventCreatedAt: data.providerEventCreatedAt ?? null,
        attemptCount: data.attemptCount ?? 1,
        errorMessage: data.errorMessage ?? null,
        processedAt: data.processedAt ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      store.billingEvents.push(record);
      return { ...record };
    });

    mock.method(billingRepository, "updateBillingEventById", async (id, data) => {
      const idx = store.billingEvents.findIndex((e) => e.id === id);
      if (idx === -1) {
        throw new Error("BillingEvent not found");
      }
      store.billingEvents[idx] = {
        ...store.billingEvents[idx],
        ...data,
        updatedAt: new Date(),
      };
      return { ...store.billingEvents[idx] };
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

    mock.method(clickRepository, "getAllUserClicks", async (userId) => {
      return store.urls.filter((u) => u.userId === userId);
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

    mock.method(stripeClient, "getStripeClient", () => createFakeStripeClient());
  });

  afterEach(() => {
    mock.restoreAll();
    clearStripeEnv();
  });

  it("1. Plans API returns FREE, PRO, BUSINESS with checkout availability flags and no secret/price IDs", async () => {
    const res = await request("/billing/plans");
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.length, 3);

    const [free, pro, business] = res.body.data;
    assert.equal(free.id, "FREE");
    assert.deepEqual(free.checkoutAvailable, { MONTHLY: false, ANNUAL: false });
    assert.equal(pro.id, "PRO");
    assert.deepEqual(pro.checkoutAvailable, { MONTHLY: true, ANNUAL: true });
    assert.equal(business.id, "BUSINESS");
    assert.deepEqual(business.checkoutAvailable, { MONTHLY: true, ANNUAL: true });

    const serialized = JSON.stringify(res.body);
    assert.ok(!serialized.includes(TEST_PRICES.PRO_MONTHLY));
    assert.ok(!serialized.includes(TEST_STRIPE_SECRET));
  });

  it("2. Checkout creation uses authenticated user, reuses Stripe customer, resolves server-side price, and does not grant paid access prematurely", async () => {
    const cookie = makeAuthCookie("user-1");

    const res = await request("/billing/checkout", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "PRO", billingInterval: "MONTHLY" }),
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.ok(res.body.data.checkoutUrl.startsWith("https://checkout.stripe.com/"));
    assert.equal(stripeMockState.customersCreated.length, 1);
    assert.equal(stripeMockState.customersCreated[0].params.email, "user1@example.com");
    assert.equal(stripeMockState.customersCreated[0].params.metadata.userId, "user-1");
    assert.equal(
      stripeMockState.customersCreated[0].opts.idempotencyKey,
      "linkfork-customer-user-1"
    );

    const sessionParams = stripeMockState.checkoutSessionsCreated[0];
    assert.equal(sessionParams.client_reference_id, "user-1");
    assert.equal(sessionParams.line_items[0].price, TEST_PRICES.PRO_MONTHLY);
    assert.equal(sessionParams.mode, "subscription");

    // Checkout session creation alone MUST NOT grant paid entitlements!
    const entRes = await request("/billing/entitlements", {
      headers: { Cookie: cookie },
    });
    assert.equal(entRes.body.data.plan, "FREE");
    assert.equal(entRes.body.data.hasPaidAccess, false);
    assert.equal(store.subscriptions.length, 0);

    // Second checkout attempt reuses the existing Stripe customer (no duplicate customer)
    const res2 = await request("/billing/checkout", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "BUSINESS", billingInterval: "ANNUAL" }),
    });
    assert.equal(res2.status, 201);
    assert.equal(stripeMockState.customersCreated.length, 1);
    assert.equal(
      stripeMockState.checkoutSessionsCreated[1].customer,
      store.users.get("user-1").stripeCustomerId
    );
    assert.equal(
      stripeMockState.checkoutSessionsCreated[1].line_items[0].price,
      TEST_PRICES.BUSINESS_ANNUAL
    );
  });

  it("3. Rejects arbitrary price IDs, amounts, customer IDs, or status supplied by frontend on checkout", async () => {
    const cookie = makeAuthCookie("user-1");

    const badPayloads = [
      { plan: "PRO", billingInterval: "MONTHLY", priceId: "price_evil_1cent" },
      { plan: "PRO", billingInterval: "MONTHLY", amount: 1 },
      { plan: "PRO", billingInterval: "MONTHLY", stripeCustomerId: "cus_other_user" },
      { plan: "PRO", billingInterval: "MONTHLY", status: "ACTIVE" },
      { plan: "FREE", billingInterval: "MONTHLY" },
      { plan: "PRO", billingInterval: "WEEKLY" },
    ];

    for (const payload of badPayloads) {
      const res = await request("/billing/checkout", {
        method: "POST",
        headers: { Cookie: cookie },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 400, `Expected 400 for ${JSON.stringify(payload)}`);
    }

    assert.equal(stripeMockState.checkoutSessionsCreated.length, 0);
  });

  it("4. Missing Stripe configuration fails safely with 503 and explicit error codes", async () => {
    const cookie = makeAuthCookie("user-1");

    // Missing STRIPE_SECRET_KEY
    mock.restoreAll();
    clearStripeEnv();
    mock.method(billingRepository, "findUserById", async () => store.users.get("user-1"));
    const findActive = async () => null;
    mock.method(billingRepository, "findActiveOrTrialingSubscriptionInternalByUserId", findActive);
    mock.method(billingRepository, "findLatestSubscriptionInternalByUserId", findActive);

    const noKeyRes = await request("/billing/checkout", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "PRO", billingInterval: "MONTHLY" }),
    });
    assert.equal(noKeyRes.status, 503);
    assert.equal(noKeyRes.body.code, "STRIPE_NOT_CONFIGURED");

    // Secret set, price ID missing
    process.env.STRIPE_SECRET_KEY = TEST_STRIPE_SECRET;
    process.env.CLIENT_URL = "http://localhost:3000";
    const noPriceRes = await request("/billing/checkout", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "PRO", billingInterval: "MONTHLY" }),
    });
    assert.equal(noPriceRes.status, 503);
    assert.equal(noPriceRes.body.code, "PRICE_NOT_CONFIGURED");

    // Missing webhook secret
    const webhookNoSecret = await sendWebhook(
      { id: "evt_no_secret", type: "invoice.paid", created: 1700000000, data: { object: {} } },
      undefined,
      TEST_WEBHOOK_SECRET
    );
    assert.equal(webhookNoSecret.status, 503);
    assert.equal(webhookNoSecret.body.code, "STRIPE_WEBHOOK_NOT_CONFIGURED");
  });

  it("5. Rejects invalid, missing, and tampered webhook signatures", async () => {
    const event = {
      id: "evt_bad_sig",
      type: "customer.subscription.created",
      created: Math.floor(Date.now() / 1000),
      data: { object: buildStripeSubscription() },
    };

    const missing = await sendWebhook(event, null);
    assert.equal(missing.status, 400);
    assert.equal(missing.body.code, "INVALID_WEBHOOK_SIGNATURE");

    const wrongSecret = await sendWebhook(event, undefined, "whsec_wrong_secret");
    assert.equal(wrongSecret.status, 400);
    assert.equal(wrongSecret.body.code, "INVALID_WEBHOOK_SIGNATURE");

    // Tampered raw body after signing
    const { payload, signature } = signStripePayload(event);
    const tampered = payload.replace("PRO", "BUSINESS");
    const tamperedRes = await request("/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": signature, "Content-Type": "application/json" },
      rawBody: tampered,
    });
    assert.equal(tamperedRes.status, 400);
    assert.equal(tamperedRes.body.code, "INVALID_WEBHOOK_SIGNATURE");
    assert.equal(store.billingEvents.length, 0);
  });

  it("6. Handles checkout.session.completed (paid and unpaid) and deduplicates duplicate events", async () => {
    const cookie = makeAuthCookie("user-1");
    const nowSec = Math.floor(Date.now() / 1000);

    // Unpaid session must NOT grant paid entitlements
    const unpaidSub = buildStripeSubscription({
      id: "sub_unpaid_1",
      customer: "cus_unpaid_1",
      status: "incomplete",
    });
    stripeMockState.subscriptionsRetrieved.set("sub_unpaid_1", unpaidSub);

    const unpaidEvent = {
      id: "evt_cs_unpaid",
      type: "checkout.session.completed",
      created: nowSec,
      data: {
        object: {
          id: "cs_unpaid_1",
          mode: "subscription",
          customer: "cus_unpaid_1",
          client_reference_id: "user-1",
          subscription: "sub_unpaid_1",
          payment_status: "unpaid",
        },
      },
    };
    const unpaidRes = await sendWebhook(unpaidEvent);
    assert.equal(unpaidRes.status, 200);

    const entUnpaid = await request("/billing/entitlements", {
      headers: { Cookie: cookie },
    });
    assert.equal(entUnpaid.body.data.plan, "FREE");
    assert.equal(entUnpaid.body.data.hasPaidAccess, false);

    // Paid session activates PRO subscription
    const paidSub = buildStripeSubscription({
      id: "sub_paid_1",
      customer: "cus_unpaid_1",
      status: "active",
    });
    stripeMockState.subscriptionsRetrieved.set("sub_paid_1", paidSub);

    const paidEvent = {
      id: "evt_cs_paid",
      type: "checkout.session.completed",
      created: nowSec + 10,
      data: {
        object: {
          id: "cs_paid_1",
          mode: "subscription",
          customer: "cus_unpaid_1",
          client_reference_id: "user-1",
          subscription: "sub_paid_1",
          payment_status: "paid",
        },
      },
    };
    const paidRes = await sendWebhook(paidEvent);
    assert.equal(paidRes.status, 200);
    assert.equal(paidRes.body.data.duplicate, false);

    const entPaid = await request("/billing/entitlements", {
      headers: { Cookie: cookie },
    });
    assert.equal(entPaid.body.data.plan, "PRO");
    assert.equal(entPaid.body.data.hasPaidAccess, true);

    // Public subscription endpoint must NOT leak internal Stripe IDs
    const subRes = await request("/billing/subscription", {
      headers: { Cookie: cookie },
    });
    assert.equal(subRes.status, 200);
    assert.equal(subRes.body.data.hasStripeSubscription, true);
    assert.equal(subRes.body.data.provider, "stripe");
    assert.equal(subRes.body.data.stripeCustomerId, undefined);
    assert.equal(subRes.body.data.stripeSubscriptionId, undefined);
    assert.equal(subRes.body.data.stripePriceId, undefined);

    // Duplicate webhook delivery must be ignored idempotently
    const dupRes = await sendWebhook(paidEvent);
    assert.equal(dupRes.status, 200);
    assert.equal(dupRes.body.data.duplicate, true);
    assert.equal(store.billingEvents.filter((e) => e.providerEventId === "evt_cs_paid").length, 1);
  });

  it("7. Handles subscription lifecycle: created, updated, invoice.paid (v23 shape), payment_failed, trial_will_end, deleted, and out-of-order events", async () => {
    const cookie = makeAuthCookie("user-1");
    const nowSec = Math.floor(Date.now() / 1000);

    // customer.subscription.created (TRIALING)
    const createdSub = buildStripeSubscription({
      id: "sub_life_1",
      customer: "cus_life_1",
      status: "trialing",
      trial_start: nowSec - 60,
      trial_end: nowSec + 7 * 86400,
    });
    stripeMockState.subscriptionsRetrieved.set("sub_life_1", createdSub);

    const createdRes = await sendWebhook({
      id: "evt_sub_created",
      type: "customer.subscription.created",
      created: nowSec,
      data: { object: createdSub },
    });
    assert.equal(createdRes.status, 200);

    let ent = await request("/billing/entitlements", { headers: { Cookie: cookie } });
    assert.equal(ent.body.data.plan, "PRO");
    assert.equal(ent.body.data.status, "TRIALING");

    // customer.subscription.trial_will_end
    const trialWarnRes = await sendWebhook({
      id: "evt_trial_warn",
      type: "customer.subscription.trial_will_end",
      created: nowSec + 10,
      data: { object: createdSub },
    });
    assert.equal(trialWarnRes.status, 200);
    assert.equal(trialWarnRes.body.data.status, "PROCESSED");

    // invoice.paid (Stripe v23 parent.subscription_details.subscription) renews to ACTIVE
    const renewedSub = {
      ...createdSub,
      status: "active",
      items: {
        data: [
          {
            id: "si_1",
            current_period_start: nowSec + 100,
            current_period_end: nowSec + 31 * 86400,
            price: { id: TEST_PRICES.PRO_MONTHLY },
          },
        ],
      },
    };
    stripeMockState.subscriptionsRetrieved.set("sub_life_1", renewedSub);

    const invoicePaidRes = await sendWebhook({
      id: "evt_inv_paid",
      type: "invoice.paid",
      created: nowSec + 100,
      data: {
        object: {
          id: "in_1",
          customer: "cus_life_1",
          status: "paid",
          parent: {
            type: "subscription_details",
            subscription_details: {
              subscription: "sub_life_1",
            },
          },
        },
      },
    });
    assert.equal(invoicePaidRes.status, 200);

    ent = await request("/billing/entitlements", { headers: { Cookie: cookie } });
    assert.equal(ent.body.data.plan, "PRO");
    assert.equal(ent.body.data.status, "ACTIVE");

    // Out-of-order older customer.subscription.updated must NOT regress state back to trialing
    const staleRes = await sendWebhook({
      id: "evt_stale_upd",
      type: "customer.subscription.updated",
      created: nowSec + 50,
      data: { object: createdSub },
    });
    assert.equal(staleRes.status, 200);
    assert.equal(staleRes.body.data.stale, true);

    ent = await request("/billing/entitlements", { headers: { Cookie: cookie } });
    assert.equal(ent.body.data.status, "ACTIVE");

    // invoice.payment_failed must mark PAST_DUE and revoke paid access even if Stripe still briefly reports active
    const failRes = await sendWebhook({
      id: "evt_inv_fail",
      type: "invoice.payment_failed",
      created: nowSec + 200,
      data: {
        object: {
          id: "in_2",
          customer: "cus_life_1",
          status: "open",
          parent: {
            type: "subscription_details",
            subscription_details: {
              subscription: "sub_life_1",
            },
          },
        },
      },
    });
    assert.equal(failRes.status, 200);

    ent = await request("/billing/entitlements", { headers: { Cookie: cookie } });
    assert.equal(ent.body.data.plan, "FREE");
    assert.equal(ent.body.data.hasPaidAccess, false);
    assert.equal(store.subscriptions[0].status, "PAST_DUE");

    // customer.subscription.deleted cancels subscription permanently
    const deletedSub = {
      ...renewedSub,
      status: "canceled",
      canceled_at: nowSec + 300,
      ended_at: nowSec + 300,
    };
    const deletedRes = await sendWebhook({
      id: "evt_sub_del",
      type: "customer.subscription.deleted",
      created: nowSec + 300,
      data: { object: deletedSub },
    });
    assert.equal(deletedRes.status, 200);
    assert.equal(store.subscriptions[0].status, "CANCELED");

    ent = await request("/billing/entitlements", { headers: { Cookie: cookie } });
    assert.equal(ent.body.data.plan, "FREE");
  });

  it("8. Cancellation at period end preserves access, reactivation restores renewal, and expired sub loses access", async () => {
    const cookie = makeAuthCookie("user-1");
    const nowSec = Math.floor(Date.now() / 1000);

    const activeSub = buildStripeSubscription({
      id: "sub_cancel_1",
      customer: "cus_cancel_1",
      status: "active",
    });
    stripeMockState.subscriptionsRetrieved.set("sub_cancel_1", activeSub);

    await sendWebhook({
      id: "evt_seed_cancel",
      type: "customer.subscription.created",
      created: nowSec,
      data: { object: activeSub },
    });

    // Cancel at period end calls Stripe subscriptions.update({ cancel_at_period_end: true })
    const cancelRes = await request("/billing/subscription/cancel", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ immediate: false }),
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data.cancellationType, "period_end");
    assert.equal(cancelRes.body.data.subscription.cancelAtPeriodEnd, true);
    assert.equal(stripeMockState.subscriptionsUpdated[0].params.cancel_at_period_end, true);

    // Still has PRO access before period ends
    const entDuring = await request("/billing/entitlements", {
      headers: { Cookie: cookie },
    });
    assert.equal(entDuring.body.data.plan, "PRO");

    // Reactivate calls Stripe subscriptions.update({ cancel_at_period_end: false })
    const reactivateRes = await request("/billing/subscription/reactivate", {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.equal(reactivateRes.status, 200);
    assert.equal(reactivateRes.body.data.subscription.cancelAtPeriodEnd, false);
    assert.equal(stripeMockState.subscriptionsUpdated[1].params.cancel_at_period_end, false);

    // Cancel at period end again, then let period expire -> access revoked & status becomes CANCELED
    await request("/billing/subscription/cancel", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ immediate: false }),
    });
    store.subscriptions[0].currentPeriodEnd = new Date(Date.now() - 1000);

    const entAfter = await request("/billing/entitlements", {
      headers: { Cookie: cookie },
    });
    assert.equal(entAfter.body.data.plan, "FREE");
    assert.equal(store.subscriptions[0].status, "CANCELED");
  });

  it("9. Failed webhook processing records FAILED status and allows safe retry", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const event = {
      id: "evt_retry_1",
      type: "customer.subscription.created",
      created: nowSec,
      data: {
        object: buildStripeSubscription({
          id: "sub_retry_1",
          customer: "cus_retry_1",
          items: {
            data: [
              {
                current_period_start: nowSec,
                current_period_end: nowSec + 86400 * 30,
                price: { id: "price_not_yet_configured" },
              },
            ],
          },
        }),
      },
    };

    const firstAttempt = await sendWebhook(event);
    assert.equal(firstAttempt.status, 500);
    assert.equal(store.billingEvents[0].status, "FAILED");
    assert.equal(store.billingEvents[0].attemptCount, 1);

    // Fix price mapping and retry same event ID -> succeeds
    process.env.STRIPE_PRO_MONTHLY_PRICE_ID = "price_not_yet_configured";
    const secondAttempt = await sendWebhook(event);
    assert.equal(secondAttempt.status, 200);
    assert.equal(secondAttempt.body.data.duplicate, false);
    assert.equal(store.billingEvents[0].status, "PROCESSED");
    assert.equal(store.billingEvents[0].attemptCount, 2);
  });

  it("10. Ownership isolation: user-2 cannot view, cancel, or reactivate user-1's subscription", async () => {
    const cookie1 = makeAuthCookie("user-1");
    const cookie2 = makeAuthCookie("user-2");
    const nowSec = Math.floor(Date.now() / 1000);

    await sendWebhook({
      id: "evt_own_1",
      type: "customer.subscription.created",
      created: nowSec,
      data: { object: buildStripeSubscription({ id: "sub_own_1", customer: "cus_own_1" }) },
    });

    const user2Sub = await request("/billing/subscription", {
      headers: { Cookie: cookie2 },
    });
    assert.equal(user2Sub.body.data.plan, "FREE");
    assert.equal(user2Sub.body.data.hasPaidAccess, false);

    const user2Hist = await request("/billing/subscription/history", {
      headers: { Cookie: cookie2 },
    });
    assert.equal(user2Hist.body.data.subscriptions.length, 0);

    const user2Cancel = await request("/billing/subscription/cancel", {
      method: "POST",
      headers: { Cookie: cookie2 },
      body: JSON.stringify({ immediate: true }),
    });
    assert.equal(user2Cancel.status, 404);

    // user-1 still has active PRO subscription
    const user1Sub = await request("/billing/subscription", {
      headers: { Cookie: cookie1 },
    });
    assert.equal(user1Sub.body.data.plan, "PRO");
  });

  it("11. Enforces URL limits, geographic analytics, basic clicks allowance, and monthly click limits with PLAN_LIMIT_REACHED / FEATURE_NOT_INCLUDED", async () => {
    const cookie = makeAuthCookie("user-1");

    // Free user CAN access basic clicks analytics
    const basicClicks = await request("/clicks", {
      headers: { Cookie: cookie },
    });
    assert.equal(basicClicks.status, 200);

    // Free user CANNOT access geographic analytics
    const geoFree = await request("/analytics/geography", {
      headers: { Cookie: cookie },
    });
    assert.equal(geoFree.status, 403);
    assert.equal(geoFree.body.code, "FEATURE_NOT_INCLUDED");
    assert.equal(geoFree.body.currentPlan, "FREE");
    assert.equal(geoFree.body.requiredPlan, "PRO");

    // Free user can create up to 2 URLs, blocked on 3rd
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
    assert.equal(u3Blocked.body.code, "PLAN_LIMIT_REACHED");
    assert.equal(u3Blocked.body.metric, "urls");
    assert.equal(u3Blocked.body.limit, 2);
    assert.equal(u3Blocked.body.currentUsage, 2);
    assert.equal(u3Blocked.body.remaining, 0);
    assert.equal(u3Blocked.body.requiredPlan, "PRO");

    // Usage endpoint distinguishes used, limit, remaining, unlimited
    const usage = await request("/billing/usage", { headers: { Cookie: cookie } });
    assert.equal(usage.status, 200);
    assert.deepEqual(usage.body.data.urls, {
      used: 2,
      limit: 2,
      remaining: 0,
      unlimited: false,
    });

    // Monthly click limit enforcement on redirect (Free limit = 3)
    const shortCode = u1.body.data.shortCode;
    for (let i = 0; i < 3; i++) {
      const redir = await request(`/${shortCode}`);
      assert.equal(redir.status, 302);
    }
    const redirBlocked = await request(`/${shortCode}`);
    assert.equal(redirBlocked.status, 403);
    assert.equal(redirBlocked.body.code, "PLAN_LIMIT_REACHED");
    assert.equal(redirBlocked.body.metric, "monthlyClicks");

    // Upgrade via verified Stripe webhook -> Pro allows 3rd URL & geographic analytics
    await sendWebhook({
      id: "evt_upgrade_pro",
      type: "customer.subscription.created",
      created: Math.floor(Date.now() / 1000),
      data: { object: buildStripeSubscription({ id: "sub_up_1", customer: "cus_up_1" }) },
    });

    const u3Allowed = await request("/urls/createUrl", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ originalUrl: "https://example.com/3" }),
    });
    assert.equal(u3Allowed.status, 201);

    const geoPro = await request("/analytics/geography", {
      headers: { Cookie: cookie },
    });
    assert.equal(geoPro.status, 200);
  });

  it("12. Legacy dev-only activation endpoint is disabled by default and always disabled in production", async () => {
    const cookie = makeAuthCookie("user-1");

    const defaultRes = await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "PRO", billingInterval: "MONTHLY" }),
    });
    assert.equal(defaultRes.status, 403);
    assert.equal(defaultRes.body.code, "DEV_BILLING_DISABLED");

    process.env.NODE_ENV = "production";
    process.env.ALLOW_DEV_BILLING = "true";
    const prodRes = await request("/billing/subscription", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ plan: "PRO", billingInterval: "MONTHLY" }),
    });
    assert.equal(prodRes.status, 403);
    assert.equal(prodRes.body.code, "DEV_BILLING_DISABLED");
  });

  it("13. evaluateSubscriptionAccess handles UNPAID, PAUSED, EXPIRED, and trial boundary safely", () => {
    const now = new Date("2026-12-01T00:00:00.000Z");
    const sevenDaysLater = new Date("2026-12-08T00:00:00.000Z");

    for (const status of ["PAST_DUE", "UNPAID", "PAUSED", "CANCELED", "INCOMPLETE", "EXPIRED"]) {
      const evaluated = billingService.evaluateSubscriptionAccess(
        { id: "sub-x", plan: "BUSINESS", status, currentPeriodEnd: sevenDaysLater },
        now
      );
      assert.equal(evaluated.hasPaidAccess, false, `${status} must not grant access`);
      assert.equal(evaluated.effectivePlan, "FREE");
    }

    const trialSub = {
      id: "sub-trial",
      plan: "PRO",
      status: "TRIALING",
      trialStart: now,
      trialEnd: sevenDaysLater,
      currentPeriodStart: now,
      currentPeriodEnd: sevenDaysLater,
      cancelAtPeriodEnd: false,
    };
    const atExactEnd = billingService.evaluateSubscriptionAccess(trialSub, sevenDaysLater);
    assert.equal(atExactEnd.hasPaidAccess, false);
    assert.equal(atExactEnd.effectiveStatus, "EXPIRED");
    assert.equal(atExactEnd.needsStatusSync, true);
  });
});
