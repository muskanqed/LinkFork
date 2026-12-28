# LinkFork Billing & Stripe Integration

This document describes the billing architecture, API contract, Stripe setup, webhook handling, and subscription enforcement in `apps/api`.

## 1. Architecture Overview

The billing module follows the existing CommonJS Express layered architecture:

- `src/config/env.js` — Environment variable parsing, Stripe Price ID mapping (`plan` + `billingInterval` -> `STRIPE_*_PRICE_ID`), reverse lookup (`priceId` -> `{ plan, billingInterval }`), and Checkout redirect URL resolution.
- `src/modules/billing/billing.config.js` — Centralized plan catalog (`FREE`, `PRO`, `BUSINESS`), limits, features, subscription statuses, error codes, and plan-upgrade helper lookups.
- `src/modules/billing/stripe.client.js` — Lazy official Stripe Node.js SDK client (`stripe@^23.4.0`, API version `2026-12-16.endive`) and raw-body webhook signature verification. Fails safely with HTTP `503` when Stripe keys are not configured.
- `src/modules/billing/billing.validation.js` — Strict Zod v4 schemas rejecting unknown fields (such as frontend-supplied `priceId`, `amount`, `stripeCustomerId`, or `status`).
- `src/modules/billing/billing.repository.js` — Prisma/MongoDB persistence for `User.stripeCustomerId`, `Subscription`, `BillingEvent`, and live usage queries. Separates public projections (no internal Stripe IDs) from internal projections.
- `src/modules/billing/billing.service.js` — Checkout session creation, Stripe customer reuse/deduplication, cancellation, reactivation, idempotent webhook processing with out-of-order protection, effective subscription evaluation, usage calculation, and entitlement enforcement.
- `src/modules/billing/billing.controller.js` — Express handlers returning consistent `{ success, data }` or `{ success: false, message, code, ...meta }` payloads.
- `src/modules/billing/billing.routes.js` — Billing routes mounted at `/billing`.
- `src/app.js` — Registers `POST /billing/webhook` with `express.raw({ type: "application/json" })` **before** `express.json()` so Stripe signature verification receives the exact unparsed body.
- `src/modules/middlewares/entitlement.middleware.js` — Reusable middleware (`requireFeature`, `requireUrlCreationAllowance`) forwarding structured entitlement errors.

## 2. Subscription Lifecycle

Statuses stored in Prisma enum `SubscriptionStatus`:

| Status | Grants Paid Access? | Notes |
| --- | --- | --- |
| `FREE` (virtual / no record) | No | Default for all users without an active/trialing subscription |
| `TRIALING` | Yes (until `trialEnd` / `currentPeriodEnd`) | Stripe-managed trial |
| `ACTIVE` | Yes (until `currentPeriodEnd`) | Verified paid subscription; preserved during period-end cancellation |
| `PAST_DUE` | No | Payment failed; access revoked until `invoice.paid` restores `ACTIVE` |
| `UNPAID` | No | Final unpaid state from Stripe |
| `PAUSED` | No | Paused subscription |
| `CANCELED` | No | Immediately canceled or elapsed after `cancelAtPeriodEnd: true` |
| `INCOMPLETE` | No | Initial payment pending or unpaid Checkout session |
| `EXPIRED` | No | `incomplete_expired` or elapsed `TRIALING`/`ACTIVE` period |

Unknown Stripe statuses fail closed to `INCOMPLETE`.

Subscription history is preserved by keeping multiple `Subscription` documents per `User`. A new `stripeSubscriptionId` creates a new document rather than overwriting prior subscriptions.

### Out-of-order and duplicate webhook safety

- Every verified Stripe event is recorded in `BillingEvent` with a unique MongoDB index on `(provider, providerEventId)`.
- Already `PROCESSED` or `IGNORED` events return HTTP `200` with `duplicate: true` without re-running mutations.
- Concurrent duplicate deliveries colliding on `P2002` also resolve cleanly with `duplicate: true`.
- `FAILED` events keep their truncated `errorMessage` and `attemptCount`, return HTTP `500` so Stripe retries, and re-run safely on retry.
- `Subscription.lastStripeEventCreatedAt` prevents older `customer.subscription.*` events from regressing newer state.
- `invoice.paid`, `invoice.payment_failed`, and `checkout.session.completed` retrieve the authoritative subscription from Stripe before updating local records.

### Stripe API Version Notes (`stripe@^23.4.0` / `2026-12-16.endive`)

- Subscription period dates are read from `items.data[0].current_period_start` and `items.data[0].current_period_end` (with fallback to top-level fields for older webhook versions).
- Invoice subscription IDs are read from `invoice.parent.subscription_details.subscription` (with fallback to top-level `invoice.subscription` for older webhook versions).

## 3. Plan & Entitlement Configuration

Defined centrally in `src/modules/billing/billing.config.js` and matched to `apps/web/app/(dashboard)/billing/page.tsx`:

| Plan | Monthly Price (UI & default) | Annual Price | Max URLs | Monthly Clicks | Key Features |
| --- | --- | --- | --- | --- | --- |
| `FREE` | `$0` | N/A | `100` | `5,000` | `basicUrlManagement`, `basicAnalytics` |
| `PRO` | `$12` | Env placeholder (`BILLING_PRO_ANNUAL_PRICE`) | `1,000` | `50,000` | + `geographicAnalytics`, `advancedAnalytics`*, `prioritySupport` |
| `BUSINESS` | `$39` | Env placeholder (`BILLING_BUSINESS_ANNUAL_PRICE`) | `10,000` | `500,000` | + `customDomains`, `apiAccess` |

\*Note: `apps/web/app/(dashboard)/billing/page.tsx` currently lists `advancedAnalytics` only under Business, while the existing backend config enables `advancedAnalytics: true` on Pro as well. No dedicated advanced analytics endpoint exists yet in `apps/api`. Annual pricing and trial duration are also not displayed in the frontend billing page.

All limits support `"unlimited"` via environment variables (stored as explicit `null`). Missing or invalid limits never default to unlimited — they fail closed to `0`.

## 4. Billing API Reference

Base URL: `http://localhost:5000`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/billing/plans` | Public | Returns available plans, features, limits, and `checkoutAvailable` flags |
| `GET` | `/billing/subscription` | Cookie JWT | Returns current effective subscription (no internal Stripe IDs) |
| `GET` | `/billing/subscription/history` | Cookie JWT | Paginated subscription history (`page`, `limit` in `10\|25\|50`) |
| `POST` | `/billing/checkout` | Cookie JWT | Creates a Stripe Checkout session and returns `{ checkoutUrl, sessionId }` |
| `POST` | `/billing/subscription/cancel` | Cookie JWT | Cancels at period end (default) or immediately (`immediate: true`) |
| `POST` | `/billing/subscription/reactivate` | Cookie JWT | Reactivates a subscription scheduled for period-end cancellation |
| `GET` | `/billing/usage` | Cookie JWT | Returns current UTC month usage (`used`, `limit`, `remaining`, `unlimited`) |
| `GET` | `/billing/entitlements` | Cookie JWT | Returns effective plan, `hasPaidAccess`, feature flags, limits, and `unlimited` flags |
| `POST` | `/billing/webhook` | Stripe Signature | Verifies raw body signature and processes Stripe lifecycle events |

Note: Legacy pre-Stripe route `POST /billing/subscription` is always disabled in `production` and disabled by default in all other environments unless `ALLOW_DEV_BILLING=true` is explicitly set.

### Examples

#### `POST /billing/checkout`

Request:
```json
{
  "plan": "PRO",
  "billingInterval": "MONTHLY"
}
```

Rejects extra keys (`priceId`, `amount`, `stripeCustomerId`, `status`, etc.) with HTTP `400`.

Response (`201`):
```json
{
  "success": true,
  "message": "Stripe Checkout session created",
  "data": {
    "sessionId": "cs_test_...",
    "checkoutUrl": "https://checkout.stripe.com/c/pay/cs_test_...",
    "plan": "PRO",
    "billingInterval": "MONTHLY"
  }
}
```

#### `GET /billing/usage`

Response (`200`):
```json
{
  "success": true,
  "data": {
    "plan": "FREE",
    "status": "FREE",
    "period": {
      "start": "2026-12-01T00:00:00.000Z",
      "end": "2027-01-01T00:00:00.000Z"
    },
    "urls": {
      "used": 12,
      "limit": 100,
      "remaining": 88,
      "unlimited": false
    },
    "monthlyClicks": {
      "used": 450,
      "limit": 5000,
      "remaining": 4550,
      "unlimited": false
    }
  }
}
```

#### `POST /billing/subscription/cancel`

Request:
```json
{ "immediate": false }
```

#### `POST /billing/subscription/reactivate`

No body required. Only succeeds when the user has an active/trialing subscription with `cancelAtPeriodEnd: true`.

#### Structured Enforcement Error (`403`)

Limit reached (`POST /urls/createUrl`, `GET /:shortCode`):
```json
{
  "success": false,
  "message": "URL limit reached for the Free plan (100 URLs max). Upgrade your plan to create more URLs.",
  "code": "PLAN_LIMIT_REACHED",
  "metric": "urls",
  "currentPlan": "FREE",
  "requiredPlan": "PRO",
  "limit": 100,
  "currentUsage": 100,
  "remaining": 0
}
```

Feature restricted (`GET /analytics/geography`):
```json
{
  "success": false,
  "message": "Your current Free plan does not include access to geographicAnalytics. Upgrade your plan to unlock this feature.",
  "code": "FEATURE_NOT_INCLUDED",
  "feature": "geographicAnalytics",
  "currentPlan": "FREE",
  "requiredPlan": "PRO"
}
```

## 5. Subscription Enforcement Points

- `POST /urls/createUrl` -> `billingService.assertCanCreateUrl(userId)` (enforces `maxUrls`)
- `GET /analytics/geography` -> `billingService.assertFeatureAccess(userId, "geographicAnalytics")` (Pro & Business only)
- `GET /clicks` & `GET /clicks/:urlId` -> `billingService.assertFeatureAccess(userId, "basicAnalytics")` (allowed on Free, Pro, Business)
- `GET /:shortCode` -> `billingService.assertWithinMonthlyClickLimit(url.userId)` (enforces `monthlyClicks`)

## 6. Environment Variables

See `apps/api/.env.example`:

- `STRIPE_SECRET_KEY` — Server-side Stripe secret key (`sk_test_...` for test mode)
- `STRIPE_WEBHOOK_SECRET` — Stripe webhook signing secret (`whsec_...`)
- `STRIPE_PRO_MONTHLY_PRICE_ID` — Recurring monthly Price ID for Pro
- `STRIPE_PRO_ANNUAL_PRICE_ID` — Recurring annual Price ID for Pro
- `STRIPE_BUSINESS_MONTHLY_PRICE_ID` — Recurring monthly Price ID for Business
- `STRIPE_BUSINESS_ANNUAL_PRICE_ID` — Recurring annual Price ID for Business
- `CLIENT_URL` — Frontend origin used to build default Checkout redirect URLs
- `STRIPE_CHECKOUT_SUCCESS_URL` — Optional override (include `{CHECKOUT_SESSION_ID}`)
- `STRIPE_CHECKOUT_CANCEL_URL` — Optional override
- `STRIPE_TRIAL_DAYS` — Optional positive integer to grant Stripe-managed trials on Checkout (leave empty or `0` for no automatic trial)

## 7. Stripe Dashboard Setup

1. Switch Stripe Dashboard to **Test mode**.
2. Create two **Products**:
   - **LinkFork Pro** with two recurring prices: Monthly (`$12/month`) and Annual (confirm final pricing before creating).
   - **LinkFork Business** with two recurring prices: Monthly (`$39/month`) and Annual (confirm final pricing before creating).
3. Copy each recurring Price ID (`price_...`) into `STRIPE_*_PRICE_ID` in `apps/api/.env`.
4. Copy the test secret key (`sk_test_...`) into `STRIPE_SECRET_KEY`.
5. For production/staging webhooks, create a webhook endpoint pointing to `https://<your-api-domain>/billing/webhook` subscribed to:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.paid`
   - `invoice.payment_failed`
   - `customer.subscription.trial_will_end`
6. Copy the webhook signing secret (`whsec_...`) into `STRIPE_WEBHOOK_SECRET`.

## 8. Local Webhook Testing (Stripe CLI)

1. Start the API server (`pnpm --filter api dev`).
2. Forward Stripe events to the raw webhook endpoint:
   ```sh
   stripe listen --forward-to localhost:5000/billing/webhook
   ```
3. Copy the printed `whsec_...` signing secret into `apps/api/.env` as `STRIPE_WEBHOOK_SECRET` and restart the API.
4. Trigger test events in another terminal:
   ```sh
   stripe trigger checkout.session.completed
   stripe trigger customer.subscription.updated
   stripe trigger invoice.paid
   stripe trigger invoice.payment_failed
   ```

## 9. Testing Checkout in Stripe Test Mode

1. Ensure `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_*_PRICE_ID`, and `CLIENT_URL` are configured and `stripe listen` is running.
2. Authenticate via `POST /auth/signup` or `POST /auth/login`.
3. Call `POST /billing/checkout` with `{ "plan": "PRO", "billingInterval": "MONTHLY" }`.
4. Open the returned `checkoutUrl` in a browser and complete payment using Stripe test card `4242 4242 4242 4242` (any future expiry, any CVC).
5. Verify the webhook updates `Subscription` in MongoDB and `GET /billing/entitlements` returns `plan: "PRO"`, `hasPaidAccess: true`.
6. Use Stripe test card `4000 0000 0000 0002` (or trigger `invoice.payment_failed`) to test payment failure handling.

## 10. Automated Tests

- Unit & HTTP integration tests (mocked Stripe API calls, real HMAC webhook signature verification over Express raw body):
  ```sh
  npm --prefix apps/api test
  ```
- Real MongoDB integration test (requires `DATABASE_URL` access):
  ```sh
  RUN_DB_TESTS=1 node --test apps/api/tests/billing.db.test.js
  ```
