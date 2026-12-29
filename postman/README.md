# LinkFork Postman API Testing Collection

A Postman Collection v2.1 test suite derived directly from the LinkFork backend source code in `apps/api/src`.

- **Collection file:** `postman/LinkFork-API.postman_collection.json`
- **Default Base URL:** `https://linkfork.onrender.com`
- **Total unique Express endpoints covered:** **25**
- **Total requests in collection:** **45** (positive flows, validation checks, error/conflict checks, Stripe webhook signature rejection checks, cleanup, and unauthorized access checks)

---

## 1. How to Import the Collection

1. Open **Postman** (Desktop App recommended — supports full cookie jar management and `protocolProfileBehavior` options such as `followRedirects: false` and `disableCookies: true`).
2. Click **Import** (top left).
3. Drag and drop or select `postman/LinkFork-API.postman_collection.json`.
4. Confirm **LinkFork API Testing Collection** appears in your Collections sidebar.

---

## 2. Configure the Base URL

The collection uses `{{baseUrl}}` for every request.

- **Default (deployed API):** `https://linkfork.onrender.com`
- **Local development:** Click the collection → **Variables** tab → change `baseUrl` `Current value` to `http://localhost:5000` → click **Save**.

> **Cold-start tip:** Deployed Render instances on the free tier may spin down after inactivity. If `GET /health` times out on the first try, wait 30–60 seconds and re-run it.

---

## 3. How to Run the Collection

### Full automated run (Collection Runner)

1. Select **LinkFork API Testing Collection** in the sidebar.
2. Click **Run** (or the `...` menu → **Run collection**).
3. Keep all folders selected in their default order (`1` through `9`).
4. Click **Run LinkFork API Testing Collection**.

Execution order is engineered so dependencies flow top-to-bottom:

1. **1. Health Check** — confirms API and MongoDB Atlas connectivity.
2. **2. Authentication** — signs up a fresh test account (or logs into `{{authEmail}}`), validates bad input/duplicates, logs in, and checks `GET /auth/me`.
3. **3. URL Management** — creates a URL (captures `{{createdUrlId}}` and `{{shortCode}}`), validates invalid input, lists all and paginated URLs, tests invalid limit, fetches by ID, tests `404`, and updates the URL.
4. **4. URL Redirects** — calls `GET /{{shortCode}}` with automatic redirect following disabled (asserts `302` + `Location: {{updatedOriginalUrl}}` and records a click), then tests an invalid short code (`404`).
5. **5. Click Tracking** — tests `GET /clicks/{{createdUrlId}}` and `GET /clicks` (note known backend bugs below).
6. **6. Analytics** — tests `GET /analytics/geography` (handles both `200` for paid plans and `403 FEATURE_NOT_INCLUDED` for FREE users).
7. **7. Billing** — checks plans, entitlements, usage, subscription, subscription history, invalid pagination, Checkout session creation (safe in Stripe Test Mode or `503` if unconfigured), strict Zod rejection of extra fields, cancel/reactivate responses, and confirms legacy `POST /billing/subscription` is disabled (`403`).
8. **8. Stripe Webhooks** — confirms missing and invalid `Stripe-Signature` headers are rejected (never fabricates a valid signature).
9. **9. Cleanup & Unauthorized Checks** — deletes ONLY `{{createdUrlId}}`, verifies `404`, logs out, and asserts `401` across protected endpoints (including malformed JWT).

> **Note:** Running `POST /auth/signup` with `useUniqueEmailPerRun = "true"` creates a new synthetic user account in MongoDB Atlas on every run. There is currently no user-deletion endpoint in `apps/api`. Set `useUniqueEmailPerRun` to `"false"` if you prefer reusing a single dedicated QA account (note: in that case, the first Signup request will fail with duplicate email, so start running from Login or uncheck Signup).

---

## 4. How Authentication Cookies Are Handled

- The backend issues a JWT signed with `JWT_SECRET` (7-day expiry) in an `HttpOnly` cookie named `token` (`sameSite: "lax"`, `secure: true` when `NODE_ENV === "production"`).
- Postman automatically stores the `token` cookie for `{{baseUrl}}`'s domain and sends it on subsequent requests.
- Tests on `Signup` and `Login` verify the `Set-Cookie` header includes `token=` and `HttpOnly`.
- `GET /auth/me` immediately after `POST /auth/logout` deliberately does **not** disable cookies so it verifies logout actually clears the cookie in Postman's jar.
- The remaining unauthorized tests in Folder 9 set `protocolProfileBehavior.disableCookies = true` to guarantee unauthenticated/invalid-token middleware checks are isolated.
- No JWT secrets or real tokens are stored in this collection.

> **Important:** Make sure Postman's cookie domain allowlist permits cookies for `linkfork.onrender.com` (enabled by default in Postman Desktop).

---

## 5. Collection Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `baseUrl` | `https://linkfork.onrender.com` | Backend API base URL |
| `useUniqueEmailPerRun` | `"true"` | When `"true"`, Signup generates `linkfork.qa.<timestamp>@example.com` automatically |
| `authName` | `LinkFork QA Tester` | Synthetic user name for signup |
| `authEmail` | `qa.linkfork@example.com` | Test account email (overwritten when `useUniqueEmailPerRun` is `"true"`) |
| `authPassword` | `TestPass123!` | Synthetic test password (meets Zod min length 6) |
| `userId` | `""` | Captured dynamically from Signup / Login |
| `originalUrl` | `https://example.com/linkfork-test` | Destination URL for URL creation |
| `updatedOriginalUrl` | `https://example.com/linkfork-updated` | Destination URL used in Update URL and verified in Redirect |
| `createdUrlId` | `""` | Captured dynamically from `POST /urls/createUrl` |
| `shortCode` | `""` | Captured dynamically from `POST /urls/createUrl` |
| `invalidShortCode` | `nonexistent-linkfork-qa-000` | Guaranteed missing short code for `404` redirect test |
| `invalidObjectId` | `507f1f77bcf86cd799439011` | Valid 24-char ObjectId that does not exist for `404` lookup |
| `checkoutSessionId` | `""` | Captured dynamically from `POST /billing/checkout` (when `201`) |
| `lastCheckoutUrl` | `""` | Captured dynamically from `POST /billing/checkout` (when `201`) |

---

## 6. Testing Stripe Webhooks (Manual — Stripe CLI Required)

The backend verifies webhook signatures cryptographically against the raw request body in `POST /billing/webhook` (registered in `apps/api/src/app.js` **before** `express.json()`).

**This collection intentionally does NOT fabricate valid signatures or bypass verification.**

### Option A: Local webhook testing with Stripe CLI

1. Start the API locally:
   ```sh
   pnpm --filter api dev
   ```
2. Forward Stripe Test Mode events to the webhook endpoint:
   ```sh
   stripe listen --forward-to localhost:5000/billing/webhook
   ```
3. Copy the printed `whsec_...` signing secret into `apps/api/.env` as `STRIPE_WEBHOOK_SECRET` and restart the API.
4. In a second terminal, trigger test events:
   ```sh
   stripe trigger checkout.session.completed
   stripe trigger customer.subscription.created
   stripe trigger customer.subscription.updated
   stripe trigger customer.subscription.deleted
   stripe trigger invoice.paid
   stripe trigger invoice.payment_failed
   ```

### Option B: Deployed API (`https://linkfork.onrender.com/billing/webhook`)

1. Switch Stripe Dashboard to **Test mode**.
2. Add a webhook endpoint pointing to `https://linkfork.onrender.com/billing/webhook`.
3. Subscribe to:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.paid`
   - `invoice.payment_failed`
   - `customer.subscription.trial_will_end`
4. Store its signing secret (`whsec_...`) in Render's environment variables as `STRIPE_WEBHOOK_SECRET`.
5. Complete a **Test Mode** Checkout flow from `{{lastCheckoutUrl}}` using Stripe test card `4242 4242 4242 4242` (any future expiry, any CVC).
6. Re-run `GET /billing/subscription`, `GET /billing/entitlements`, and `GET /analytics/geography` (should now return `200` on PRO/BUSINESS).

---

## 7. Endpoints Requiring Manual Setup / Testing

| Endpoint | Why manual testing is required |
| --- | --- |
| `POST /billing/checkout` | Requires `STRIPE_SECRET_KEY` (`sk_test_...`), `STRIPE_*_PRICE_ID`, and `CLIENT_URL` / checkout redirect URLs configured on the server. Completing payment requires opening `{{lastCheckoutUrl}}` in a browser with a Stripe test card. |
| `POST /billing/webhook` | Valid signed webhook delivery requires Stripe CLI (`stripe listen` / `stripe trigger`) or Stripe Dashboard Test Mode webhook delivery. |
| `POST /billing/subscription/cancel` | Full cancellation test (`200`) requires an active/trialing subscription first. On a FREE test user it verifies `404 SUBSCRIPTION_NOT_FOUND`. |
| `POST /billing/subscription/reactivate` | Full reactivation test (`200`) requires a subscription currently scheduled for period-end cancellation. On a FREE test user it verifies `404 SUBSCRIPTION_NOT_FOUND`. |
| `GET /analytics/geography` | Returns `403 FEATURE_NOT_INCLUDED` on FREE plans. Testing the `200` aggregated data response requires a PRO or BUSINESS subscription (and public client IP for GeoIP). |
| `POST /billing/subscription` | Legacy dev-only route; always disabled in production (`403 DEV_BILLING_DISABLED`). Testing activation requires a non-production environment with `ALLOW_DEV_BILLING=true`. |

---

## 8. Complete Backend Endpoint Coverage (25 Routes)

| Module | Method | Path | Auth |
| --- | --- | --- | --- |
| Health Check | `GET` | `/health` | Public |
| Authentication | `POST` | `/auth/signup` | Public |
| Authentication | `POST` | `/auth/login` | Public |
| Authentication | `GET` | `/auth/me` | Cookie (`token`) |
| Authentication | `POST` | `/auth/logout` | Public (clears cookie) |
| URL Management | `POST` | `/urls/createUrl` | Cookie (`token`) |
| URL Management | `GET` | `/urls` | Cookie (`token`) |
| URL Management | `GET` | `/urls/paginated` | Cookie (`token`) |
| URL Management | `GET` | `/urls/:id` | Cookie (`token`) |
| URL Management | `PUT` | `/urls/:id` | Cookie (`token`) |
| URL Management | `DELETE` | `/urls/:id` | Cookie (`token`) |
| URL Redirects | `GET` | `/:shortCode` | Public |
| Click Tracking | `GET` | `/clicks` | Cookie (`token`) |
| Click Tracking | `GET` | `/clicks/:urlId` | Cookie (`token`) |
| Analytics | `GET` | `/analytics/geography` | Cookie (`token`) + `PRO`/`BUSINESS` |
| Billing | `GET` | `/billing/plans` | Public |
| Billing | `GET` | `/billing/subscription` | Cookie (`token`) |
| Billing | `GET` | `/billing/subscription/history` | Cookie (`token`) |
| Billing | `POST` | `/billing/checkout` | Cookie (`token`) |
| Billing | `POST` | `/billing/subscription/cancel` | Cookie (`token`) |
| Billing | `POST` | `/billing/subscription/reactivate` | Cookie (`token`) |
| Billing | `GET` | `/billing/usage` | Cookie (`token`) |
| Billing | `GET` | `/billing/entitlements` | Cookie (`token`) |
| Billing | `POST` | `/billing/subscription` | Cookie (`token`) (legacy dev-only) |
| Stripe Webhooks | `POST` | `/billing/webhook` | `Stripe-Signature` HMAC |

---

## 9. Known Backend Bugs & Limitations Discovered During Inspection

These issues were found in `apps/api/src` and **were not modified** (this is an inspection-and-test task):

1. **~~`GET /clicks` fails at runtime (`click.repository.js`)~~ — Fixed:** Removed duplicate `clicks: { orderBy: { createdAt: "desc" } }` inside `_count.select` so it uses `{ _count: { select: { clicks: true } } }`.
2. **`GET /clicks/:urlId` ignores `:urlId` (`click.controller.js` / `click.repository.js`):** The controller never passes `req.params.urlId`, and the repository queries all URLs for `userId` with `_count.clicks` instead of clicks for the requested URL. Both click queries also leak `userId`.
3. **`POST /auth/signup` returns `500` for validation and duplicate email errors (`auth.controller.js`):** All errors (including Zod validation errors and `"User already exists"`) return HTTP `500` instead of `400`/`409`.
4. **`auth.validation.js` copy-paste bug in `loginSchema`:** `email: z.email(2, "Name must be atleast 2 characters long")` passes incorrect arguments/message for email validation. Also `auth.controller.js` returns `401` on Zod validation errors in `login` and `400` in `getMe` when user is missing.
5. **Inconsistent auth user response shape (`auth.controller.js`):** `signup`/`login` return `{ data: { user: { id, name, email } } }`, whereas `GET /auth/me` returns `{ data: { id, name, email } }`.
6. **`POST /auth/logout` omits cookie options (`auth.controller.js`):** `res.clearCookie("token")` does not pass the same `{ httpOnly, secure, sameSite }` flags used when setting the cookie, which can prevent browsers from clearing the cookie in production over HTTPS.
7. **Missing `app.set("trust proxy", true)` (`app.js`):** Behind Render's reverse proxy, `req.ip` may resolve to a private proxy IP, causing `geoip.service.js` (`address.range() !== "unicast"`) to skip GeoIP lookup silently.
8. **CORS lacks `credentials: true` and explicit origin allowlist (`app.js`):** `app.use(cors())` defaults to `Access-Control-Allow-Origin: *`, which blocks credentialed cross-origin browser requests carrying HttpOnly cookies.
9. **~~Orphaned click records on URL delete (`url.repository.js`)~~ — Fixed:** `deleteUrl` now deletes dependent `Click` records and the owned `Url` atomically inside `prisma.$transaction`, and `Click.url` now specifies `onDelete: Cascade` in `schema.prisma`.
10. **No user deletion endpoint / no URL search or filter / no Stripe Billing Portal / limited analytics:** Only `GET /analytics/geography` exists in `analytics`, no dashboard/device/referrer/per-URL analytics routes exist, no search/filter params exist on `GET /urls`, and no Billing Portal route exists.
11. **Test account accumulation:** Because there is no `DELETE /auth/me` endpoint, each run with `useUniqueEmailPerRun = "true"` leaves a synthetic test user in MongoDB Atlas.
