const { describe, it, before, after, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret";
process.env.NODE_ENV = "test";

const app = require("../src/app");
const prisma = require("../src/config/db");
const urlRepository = require("../src/modules/url/url.repository");
const billingService = require("../src/modules/billing/billing.service");

const USER_A = "65f1a2b3c4d5e6f7a8b9c001";
const USER_B = "65f1a2b3c4d5e6f7a8b9c002";
const URL_ID = "65f1a2b3c4d5e6f7a8b9c011";
const MISSING_URL_ID = "507f1f77bcf86cd799439011";

const makeCookie = (userId) =>
  `token=${jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "1h" })}`;

describe("URL Deletion API (DELETE /urls/:id)", () => {
  let server;
  let baseUrl;
  const originalTransaction = prisma.$transaction;

  const stubTransaction = (impl) => {
    Object.defineProperty(prisma, "$transaction", {
      value: impl,
      configurable: true,
      writable: true,
    });
  };

  const restoreTransaction = () => {
    if (originalTransaction === undefined) {
      delete prisma.$transaction;
    } else {
      Object.defineProperty(prisma, "$transaction", {
        value: originalTransaction,
        configurable: true,
        writable: true,
      });
    }
  };

  const request = async (path, options = {}) => {
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const res = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, body: json };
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

  afterEach(() => {
    mock.restoreAll();
    restoreTransaction();
  });

  it("deletes an owned URL along with its child clicks and subsequent GET returns 404", async () => {
    const urls = new Map([
      [
        URL_ID,
        {
          id: URL_ID,
          userId: USER_A,
          originalUrl: "https://example.com/with-clicks",
          shortCode: "abc1234",
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    ]);
    const clicks = [
      { id: "65f1a2b3c4d5e6f7a8b9c101", urlId: URL_ID },
      { id: "65f1a2b3c4d5e6f7a8b9c102", urlId: URL_ID },
    ];
    const txCalls = [];

    stubTransaction(async (fn) => {
      const tx = {
        url: {
          findFirst: async ({ where, select }) => {
            txCalls.push(["url.findFirst", where]);
            const u = urls.get(where.id);
            if (!u || u.userId !== where.userId) return null;
            if (select) {
              const out = {};
              for (const key of Object.keys(select)) {
                if (select[key]) out[key] = u[key];
              }
              return out;
            }
            return u;
          },
          deleteMany: async ({ where }) => {
            txCalls.push(["url.deleteMany", where]);
            const remainingClicks = clicks.filter((c) => c.urlId === where.id);
            if (remainingClicks.length > 0) {
              const err = new Error(
                "The change you are trying to make would violate the required relation 'ClickToUrl'"
              );
              err.code = "P2014";
              throw err;
            }
            const u = urls.get(where.id);
            if (!u || u.userId !== where.userId) return { count: 0 };
            urls.delete(where.id);
            return { count: 1 };
          },
        },
        click: {
          deleteMany: async ({ where }) => {
            txCalls.push(["click.deleteMany", where]);
            let removed = 0;
            for (let i = clicks.length - 1; i >= 0; i--) {
              if (clicks[i].urlId === where.urlId) {
                clicks.splice(i, 1);
                removed++;
              }
            }
            return { count: removed };
          },
        },
      };
      return fn(tx);
    });

    mock.method(urlRepository, "findById", async (id) => urls.get(id) || null);

    const delRes = await request(`/urls/${URL_ID}`, {
      method: "DELETE",
      headers: { Cookie: makeCookie(USER_A) },
    });

    assert.equal(delRes.status, 200);
    assert.deepEqual(delRes.body, {
      success: true,
      message: "URL deleted successfully",
      data: {
        id: URL_ID,
        originalUrl: "https://example.com/with-clicks",
        shortCode: "abc1234",
      },
    });
    assert.equal(urls.size, 0);
    assert.equal(clicks.length, 0);
    assert.deepEqual(txCalls, [
      ["url.findFirst", { id: URL_ID, userId: USER_A }],
      ["click.deleteMany", { urlId: URL_ID }],
      ["url.deleteMany", { id: URL_ID, userId: USER_A }],
    ]);

    const getRes = await request(`/urls/${URL_ID}`, {
      headers: { Cookie: makeCookie(USER_A) },
    });

    assert.equal(getRes.status, 404);
    assert.deepEqual(getRes.body, {
      success: false,
      message: "URL not found",
    });
  });

  it("prevents another user from deleting a URL or its clicks (returns 404)", async () => {
    const urls = new Map([
      [
        URL_ID,
        {
          id: URL_ID,
          userId: USER_A,
          originalUrl: "https://example.com/private",
          shortCode: "priv123",
        },
      ],
    ]);
    const clicks = [{ id: "65f1a2b3c4d5e6f7a8b9c103", urlId: URL_ID }];
    let clickDeleteCalled = false;
    let urlDeleteCalled = false;

    stubTransaction(async (fn) => {
      const tx = {
        url: {
          findFirst: async ({ where }) => {
            const u = urls.get(where.id);
            return u && u.userId === where.userId ? u : null;
          },
          deleteMany: async () => {
            urlDeleteCalled = true;
            return { count: 0 };
          },
        },
        click: {
          deleteMany: async () => {
            clickDeleteCalled = true;
            return { count: 0 };
          },
        },
      };
      return fn(tx);
    });

    const res = await request(`/urls/${URL_ID}`, {
      method: "DELETE",
      headers: { Cookie: makeCookie(USER_B) },
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, {
      success: false,
      message: "URL not found",
    });
    assert.equal(clickDeleteCalled, false);
    assert.equal(urlDeleteCalled, false);
    assert.equal(urls.has(URL_ID), true);
    assert.equal(clicks.length, 1);
  });

  it("returns 404 when deleting a non-existent valid ObjectId", async () => {
    stubTransaction(async (fn) => {
      return fn({
        url: {
          findFirst: async () => null,
          deleteMany: async () => {
            throw new Error("Should not call deleteMany");
          },
        },
        click: {
          deleteMany: async () => {
            throw new Error("Should not call click.deleteMany");
          },
        },
      });
    });

    const res = await request(`/urls/${MISSING_URL_ID}`, {
      method: "DELETE",
      headers: { Cookie: makeCookie(USER_A) },
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, {
      success: false,
      message: "URL not found",
    });
  });

  it("returns 400 without querying MongoDB when deleting an invalid ObjectId", async () => {
    let txCalled = false;
    stubTransaction(async () => {
      txCalled = true;
    });

    const res = await request("/urls/not-a-valid-object-id", {
      method: "DELETE",
      headers: { Cookie: makeCookie(USER_A) },
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body, {
      success: false,
      message: "Invalid URL ID format",
    });
    assert.equal(txCalled, false);
  });

  it("returns 400 for invalid ObjectId on GET and PUT /urls/:id", async () => {
    let findCalled = false;
    mock.method(urlRepository, "findById", async () => {
      findCalled = true;
      return null;
    });

    const getRes = await request("/urls/abc1234", {
      headers: { Cookie: makeCookie(USER_A) },
    });
    assert.equal(getRes.status, 400);
    assert.equal(getRes.body.message, "Invalid URL ID format");

    const putRes = await request("/urls/abc1234", {
      method: "PUT",
      headers: { Cookie: makeCookie(USER_A) },
      body: JSON.stringify({ originalUrl: "https://example.com/updated" }),
    });
    assert.equal(putRes.status, 400);
    assert.equal(putRes.body.message, "Invalid URL ID format");
    assert.equal(findCalled, false);
  });

  it("returns 404 when a concurrent delete causes deleteMany count === 0", async () => {
    stubTransaction(async (fn) => {
      return fn({
        url: {
          findFirst: async () => ({
            id: URL_ID,
            originalUrl: "https://example.com/race",
            shortCode: "race123",
          }),
          deleteMany: async () => ({ count: 0 }),
        },
        click: {
          deleteMany: async () => ({ count: 0 }),
        },
      });
    });

    const res = await request(`/urls/${URL_ID}`, {
      method: "DELETE",
      headers: { Cookie: makeCookie(USER_A) },
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, {
      success: false,
      message: "URL not found",
    });
  });

  it("returns 401 when unauthenticated", async () => {
    const res = await request(`/urls/${URL_ID}`, {
      method: "DELETE",
    });

    assert.equal(res.status, 401);
    assert.deepEqual(res.body, {
      success: false,
      message: "Authentication required",
    });
  });

  it("maps Prisma error codes accurately instead of returning raw 400 errors", async () => {
    const cases = [
      { code: "P2014", expectedStatus: 409 },
      { code: "P2023", expectedStatus: 400 },
      { code: "P2025", expectedStatus: 404 },
      { code: "UNKNOWN", expectedStatus: 500 },
    ];

    for (const tc of cases) {
      mock.restoreAll();
      mock.method(urlRepository, "deleteUrl", async () => {
        const err = new Error(`Prisma error ${tc.code}`);
        err.code = tc.code;
        throw err;
      });

      const res = await request(`/urls/${URL_ID}`, {
        method: "DELETE",
        headers: { Cookie: makeCookie(USER_A) },
      });

      assert.equal(res.status, tc.expectedStatus, `Expected ${tc.expectedStatus} for ${tc.code}`);
      assert.equal(res.body.success, false);
      assert.equal(typeof res.body.message, "string");
    }
  });

  it("preserves create, list, get, update, and paginated URL endpoints", async () => {
    const sampleUrl = {
      id: URL_ID,
      userId: USER_A,
      originalUrl: "https://example.com/initial",
      shortCode: "init123",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    mock.method(billingService, "assertCanCreateUrl", async () => ({}));
    mock.method(urlRepository, "createUrl", async () => ({
      id: sampleUrl.id,
      originalUrl: sampleUrl.originalUrl,
      shortCode: sampleUrl.shortCode,
      createdAt: sampleUrl.createdAt,
      updatedAt: sampleUrl.updatedAt,
    }));
    mock.method(urlRepository, "findByUserId", async () => [sampleUrl]);
    mock.method(urlRepository, "findById", async (id) =>
      id === URL_ID ? sampleUrl : null
    );
    mock.method(urlRepository, "updateUrl", async (id, data) => ({
      id,
      originalUrl: data.originalUrl,
      shortCode: sampleUrl.shortCode,
      createdAt: sampleUrl.createdAt,
      updatedAt: sampleUrl.updatedAt,
    }));
    mock.method(urlRepository, "findByUserIdPaginated", async () => [sampleUrl]);
    mock.method(urlRepository, "countByUserId", async () => 1);

    const cookie = makeCookie(USER_A);

    const createRes = await request("/urls/createUrl", {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ originalUrl: "https://example.com/initial" }),
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.data.id, URL_ID);

    const listRes = await request("/urls", { headers: { Cookie: cookie } });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.length, 1);

    const getRes = await request(`/urls/${URL_ID}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.body.data.id, URL_ID);
    assert.equal("userId" in getRes.body.data, false);

    const updateRes = await request(`/urls/${URL_ID}`, {
      method: "PUT",
      headers: { Cookie: cookie },
      body: JSON.stringify({ originalUrl: "https://example.com/updated" }),
    });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.originalUrl, "https://example.com/updated");

    const pageRes = await request("/urls/paginated?page=1&limit=10", {
      headers: { Cookie: cookie },
    });
    assert.equal(pageRes.status, 200);
    assert.equal(pageRes.body.data.pagination.totalItems, 1);
  });
});
