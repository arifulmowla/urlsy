# urlsy.cc

urlsy.cc is a URL shortener application built with Next.js App Router.

## Prerequisites

1. Node.js 20+
2. npm 10+
3. A Neon PostgreSQL database

## Environment Setup

1. Copy `.env.example` to `.env`.
2. Fill these values:
- `DATABASE_URL`: Neon pooled connection URL
- `DIRECT_URL`: Neon direct connection URL for Prisma migrations
- `APP_BASE_URL`: public base URL (for local: `http://localhost:3000`)
- `NEXT_PUBLIC_APP_URL`: app URL used by Stripe return redirects
- `IP_HASH_SALT`: secret used to hash visitor IPs before storage
- `AUTH_SECRET`: long random secret for Auth.js sessions
- `AUTH_URL`: app URL (for local: `http://localhost:3000`)
- `GOOGLE_CLIENT_ID`: Google OAuth client id
- `GOOGLE_CLIENT_SECRET`: Google OAuth client secret
- `MOBILE_JWT_SECRET`: secret for mobile JWT access tokens
- `STRIPE_SECRET_KEY`: Stripe secret API key
- `STRIPE_WEBHOOK_SECRET`: Stripe webhook signing secret
- `STRIPE_PRICE_PRO_MONTHLY_USD`: Stripe Price ID for `$5/month`
- `STRIPE_PRICE_PRO_YEARLY_USD`: Stripe Price ID for `$48/year`

## Install and Run

```bash
npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
npm run dev
```

Open `http://localhost:3000`.

## Backend Commands

```bash
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
npm run prisma:studio
```

## API Verification

### ChatGPT MCP

The existing Next.js dev server serves `POST http://localhost:3000/api/mcp`. The app uses `APP_BASE_URL` to determine the OAuth resource and calls the existing links and analytics handlers directly. No additional service is required.

```bash
curl -i -X POST http://localhost:3000/api/mcp
```

By default this returns HTTP 404 with `{"error":"disabled"}`. When enabled in account-only mode, anonymous requests receive HTTP 401 with an OAuth discovery challenge. Keep `URLSY_MCP_RESOURCE` and `URLSY_MCP_EXCHANGE_SECRET` blank for this route. Development allows loopback HTTP. Production requires HTTPS.

#### Guest shortening and click totals

Set `URLSY_CHATGPT_GUEST_ENABLED=true` alongside the existing OAuth configuration to test mixed authentication on the Next.js endpoint. Leave it unset for account-only mode. The standalone server is unchanged. With mixed authentication, requests without credentials can discover tools. Account tools still require authorization and return an OAuth challenge. Invalid credentials always receive HTTP 401.

- Ask “Prepare a guest link for https://example.org.” The `prepare_guest_link` tool returns a pending review URL. Its fragment includes the destination, so use only public URLs. Check the destination in a signed-out browser and choose **Create public link**. Only this action calls the existing `POST /api/shorten`. The resulting public URL appears in the browser.
- Ask “Where can I see my guest click totals?” The `view_guest_clicks` tool returns the URLsy page. Use the same browser to see the last ten active, unclaimed ChatGPT guest links. The existing HTTP-only guest cookie lasts 30 days after guest creation. The tool receives neither the cookie nor click data.
- The new `chatgpt_guest` source has a separate quota of three requests per hashed IP per UTC day. Shared IPs share the quota. It rejects mobile tokens and signed-in sessions. Existing `mobile_guest` and `homepage_hero` limits and account ownership behavior are unchanged.
- Account creation of links remains independently controlled by `URLSY_CHATGPT_CREATE_ENABLED`, the `links:create` grant and explicit approval in URLsy. Guest mode never supplies that permission.

Run `npm test` and `bash tests/integration/run.sh` to verify the route using isolated data. The optional `bash tests/integration/run.sh --browser` test uses Chrome, Playwright and a temporary HTTPS origin to check all five tools without contacting ChatGPT. Use Node 22.23+, PostgreSQL command-line tools and OpenSSL 3. If Playwright is installed elsewhere, set `PLAYWRIGHT_MODULE` to its absolute package directory.

With the sibling `urlsy-app` checkout present, include its actual API client in the browser test by running

```bash
URLSY_TEST_MOBILE=1 bash tests/integration/run.sh --browser
URLSY_TEST_GUEST=true URLSY_TEST_MOBILE=1 bash tests/integration/run.sh --browser
```

The test uses the web app's token signer and fictional accounts. It checks mobile and MCP access to the same links, token separation, plan limits, analytics, pagination, guest shortening and continued mobile access after disconnect. Only the test process points the mobile client at the temporary server. Run `node --test tests/google.test.cjs` in `urlsy-app` for the offline sign-in configuration tests.

#### Development branch

Push tested changes to `development` for the protected Vercel Preview. Configure
these settings for that Git branch only. The prebuild check stops a deployment
when the branch origin, database target, read-only settings or secrets are wrong.

- Set `APP_BASE_URL`, `AUTH_URL` and `NEXT_PUBLIC_APP_URL` to the HTTPS origin
  for `VERCEL_BRANCH_URL`. Register its `/api/auth/callback/google` URL on the
  test Google web client before browser sign-in.
- Set `URLSY_DEVELOPMENT_DB_HOST` to the direct Neon development hostname.
  Use the pooled host for `DATABASE_URL` and the direct host for `DIRECT_URL`,
  both with `sslmode=require`, database `urlsy_preview` and the restricted
  `urlsy_development_app` login. Migrations run separately with an owner login.
- Use independent, random values of at least 32 characters for `AUTH_SECRET`,
  `MOBILE_JWT_SECRET`, `IP_HASH_SALT` and `URLSY_CHATGPT_CLIENT_SECRET`.
  Set the matching test `URLSY_CHATGPT_CLIENT_ID`.
- Enable `URLSY_CHATGPT_ENABLED=true`. Keep `URLSY_CHATGPT_CREATE_ENABLED=false`
  and `URLSY_GOOGLE_ACCOUNT_SYNC=false`. Leave standalone MCP settings unset.

Run `npm test` before pushing. The build check runs automatically on Vercel.
Keep deployment protection enabled. A public plugin needs a separately
verified public endpoint and its own OAuth client.

#### Preview and release

1. Use an isolated preview database with synthetic records. Confirm both `DATABASE_URL` and `DIRECT_URL` point to it before running `npx prisma migrate status` and `npx prisma migrate deploy`. The build regenerates Prisma Client without applying migrations.
2. Set `APP_BASE_URL` and `AUTH_URL` to the stable HTTPS preview origin. Use preview-only Google OAuth credentials and register the web sign-in callback at `/api/auth/callback/google`. Use separate preview values for `AUTH_SECRET` and `MOBILE_JWT_SECRET`.
3. Configure the registered `URLSY_CHATGPT_CLIENT_ID` and a separate random `URLSY_CHATGPT_CLIENT_SECRET`. Both this secret and `AUTH_SECRET` must be at least 32 characters long. Enable `URLSY_CHATGPT_ENABLED` only in preview for consent, read access and revocation tests. Check `/.well-known/oauth-protected-resource/api/mcp` and the registered callback `https://chatgpt.com/connector_platform_oauth_redirect`. Enable `URLSY_CHATGPT_CREATE_ENABLED` separately to test owner approval.
4. Before production, verify the live sign-in flows and the existing mobile client in preview. Confirm the production backup and review pending migrations. Keep `URLSY_CHATGPT_ENABLED`, `URLSY_CHATGPT_CREATE_ENABLED` and `URLSY_GOOGLE_ACCOUNT_SYNC` false for initial rollout. Keep existing production authentication keys unchanged.
5. Verify mobile sign-in, link management and analytics. If regressions appear, restore the previous deployment and retain the additive tables. Disabling ChatGPT blocks access but preserves existing grants.

### Create a short link

```bash
curl -X POST http://localhost:3000/api/shorten \
  -H "Content-Type: application/json" \
  -d '{"url":"example.com/docs","source":"homepage_hero"}'
```

Expected response:

```json
{ "shortUrl": "http://localhost:3000/abc1234", "code": "abc1234" }
```

Follow the short link:

```bash
curl -i http://localhost:3000/abc1234
```

Expected behavior: HTTP `307` redirect to the original URL when code exists.

## Auth and Dashboard

1. Visit `/login` and sign in with Google.
2. After OAuth, users are redirected through `/auth/claim` to `/dashboard`.
3. Dashboard includes:
- KPI cards: total links, total clicks, last 7 days clicks
- Create link card
- Links table with copy and delete actions
- Usage bar with free/pro limits
- Billing page at `/dashboard/billing`

## Billing and Webhooks

1. Create Stripe products/prices for Pro Monthly (`$5`) and Pro Yearly (`$48`), then set the two price IDs in `.env`.
2. Start the Stripe CLI listener and forward events:

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
```

3. Copy the emitted signing secret into `STRIPE_WEBHOOK_SECRET`.
4. Supported webhook events:
- `checkout.session.completed`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.paid`
- `invoice.payment_failed`

### Billing API quick checks

Start checkout session (authenticated):

```bash
curl -X POST http://localhost:3000/api/billing/checkout \
  -H "Content-Type: application/json" \
  -d '{"interval":"month"}'
```

Open billing portal (authenticated):

```bash
curl -X POST http://localhost:3000/api/billing/portal
```

Sync plan after checkout return (authenticated):

```bash
curl -X POST http://localhost:3000/api/billing/sync \
  -H "Content-Type: application/json" \
  -d '{"sessionId":"cs_test_..."}'
```

### Local billing troubleshooting

1. Keep `stripe listen --forward-to localhost:3000/api/stripe/webhook` running while testing checkout.
2. Ensure `STRIPE_SECRET_KEY`, `STRIPE_PRICE_PRO_*`, and webhook secret all belong to the same Stripe account and mode.
3. If checkout succeeds but UI remains Free, open `/dashboard/billing?status=success&session_id=...` and use the sync flow (or call `/api/billing/sync` manually).
