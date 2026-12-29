const { describe, it, before, after, afterEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret";
process.env.NODE_ENV = "test";

const app = require("../src/app");
const prisma = require("../src/config/db");
const billingService = require("../src/modules/billing/billing.service");

const USER_ID = "65f1a2b3c4d5e6f7a8b9c001";
const makeCookie = (userId) =>
  `token=${jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "1h" })}`;

describe("Click Tracking API (GET /clicks)", () => {
  let server;
  let baseUrl;

  before(async () => {
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it("queries prisma.url.findMany with valid _count.select.clicks (no orderBy inside _count.select)", async () => {
    let capturedArgs = null;
    const originalFindMany = prisma.url.findMany;
    mock.method(billingService, "assertFeatureAccess", async () => ({}));
    Object.defineProperty(prisma.url, "findMany", {
      value: async (args) => {
        capturedArgs = args;
        return [
          {
            id: "65f1a2b3c4d5e6f7a8b9c011",
            originalUrl: "https://example.com",
            shortCode: "abc1234",
            _count: { clicks: 2 },
          },
        ];
      },
      configurable: true,
      writable: true,
    });

    try {
      const res = await fetch(`${baseUrl}/clicks`, {
        headers: { Cookie: makeCookie(USER_ID) },
      });
      const body = await res.json();

      assert.equal(res.status, 200);
      assert.equal(body.success, true);
      assert.equal(body.data.length, 1);
      assert.deepEqual(capturedArgs.include, {
        _count: {
          select: {
            clicks: true,
          },
        },
      });
    } finally {
      Object.defineProperty(prisma.url, "findMany", {
        value: originalFindMany,
        configurable: true,
        writable: true,
      });
    }
  });
});
