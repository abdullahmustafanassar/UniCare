# UniCare Egypt

A responsive, database-backed healthcare navigation demo, with a facility and doctor directory, appointment calendars, insurance quotes and claims, sample reports, a CMS and 50 sourced articles. The application is a demo and must not process real national IDs, medical records, insurance information or payments.

## Build and test

Use Node.js 24 or later. No npm libraries are needed to build or run the included tests.

```sh
node worker/build.mjs
node qa.mjs
node worker/seo-check.mjs
```

The Worker entry point is `dist/server/index.js`. The build embeds the web assets, seed data and UI. The database schema is in `drizzle/`; migrations need to run before the first API request.

## Run against a test database

1. Copy `wrangler.example.jsonc` to `wrangler.jsonc`. Substitute the ID and name of a dedicated test database, bound as `DB`.
2. Copy `.dev.vars.example` to `.dev.vars` for local testing. Replace both placeholder values with distinct, unique test passwords. For a hosted deployment, set these as encrypted secrets instead. Never commit the real values or copy the live demo's credentials.
3. With Wrangler installed and configured, apply the local schema and start the Worker:

   ```sh
   npx wrangler d1 migrations apply DB --local
   npx wrangler dev
   ```

The first API request seeds the demo catalog. Configure both secrets **before** the first API request to seed the named accounts: `demo-admin` uses `UNICARE_ADMIN_PASSWORD`; the seeded patient, doctor and insurance reviewer use `UNICARE_TEST_PASSWORD`. Patient or doctor registration uses an explicitly chosen test password. A fictional identity and consent are required for the sample insurer lookup. The upload form only accepts the exact sample files served by the demo.

For a private ChatGPT Sites deployment, use your own Site's hosting configuration with the `DB` binding. This source export does not change the live Site's connection or configure automatic deployment. Use private access controls independent of the demonstration login. The site sends noindex headers; do not make a production healthcare launch with this demo configuration.

## Repository contents

- `public/`: UI, assets, and synthetic editorial and facility data.
- `worker/`: API, deterministic build, and application tests.
- `drizzle/`: database migration.
- `wrangler.example.jsonc` and `.openai/hosting.example.json`: portable configuration examples.

The export intentionally excludes built output, credentials, hosted database rows, account sessions, and instance-specific settings.

## Deploy on Vercel

The original ChatGPT Sites demo receives a Cloudflare `DB` binding automatically; Vercel does not. The Vercel handler in `api/unicare.mjs` translates the same SQLite queries to Turso. It applies the idempotent schema on first connection and seeds fictional records. **No hosted UniCare data is copied.**

1. In your Vercel project, use the repository root. Leave the framework preset as **Other** and clear any old overrides for the build command or output directory. The committed `vercel.json` supplies those settings and routes both pages and API requests.
2. To enable the database workflows, install [Turso in Vercel Marketplace](https://vercel.com/marketplace/tursocloud/database) and connect a **separate test database** to the UniCare project. The integration sets `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. Use Vercel's environment-variable dashboard for secrets, never GitHub or chat.
3. Set distinct, randomly generated test passwords (at least 16 characters) as `UNICARE_ADMIN_PASSWORD` and `UNICARE_TEST_PASSWORD` before the first database-backed request. The hosted ChatGPT demo passwords are not reused. Enable Vercel Deployment Protection or another access gate before sharing any admin-enabled deployment.
4. Redeploy after setting or changing environment variables. The link should browse in read-only mode when no database is configured; sign-in, reservations, uploads and admin editing require the database.

To rotate the seeded Vercel demo administrator's password, set a new sensitive `UNICARE_ADMIN_PASSWORD` and set or increase the positive integer `UNICARE_ADMIN_PASSWORD_VERSION` in Production before redeploying. Rotation invalidates that administrator's existing sessions, not patient or doctor sessions. Changing the password without increasing the version does not rotate a previously seeded account.

Preview uses no database unless both `UNICARE_PREVIEW_TURSO_DATABASE_URL` and `UNICARE_PREVIEW_TURSO_AUTH_TOKEN` are set. Configure them only for the protected review branch, using a separate, newly created Turso database and a database-scoped credential. Never clone production data or reuse its token. If production integration variables are also present in Preview, matching hostnames or tokens are rejected. Use unique fictional account credentials scoped to that Preview and keep outbound email and private storage disabled. Redeploy after any environment change; existing Preview builds are unaffected.

Use `npm ci` and `npm test` for the Vercel adapter tests in addition to the existing demo checks.

### General enquiries by email

The /contact page has a general enquiry form and a separate, labelled fictional CMS enquiry. The contact-email route does not read or write patient/demo records. If mail and verification are not configured, the real form is disabled and no verification script is loaded. The existing sample flow remains available.

Before enabling this in Vercel Production, verify the destination inbox info@unicareegy.com can receive mail, authorize and verify `unicareegy.com` for Resend sending while keeping Lark as the receiving provider, and provision a Turnstile widget restricted to www.unicareegy.com. Set:

- UNICARE_CONTACT_FROM (use `UniCare Website <info@unicareegy.com>`)
- RESEND_API_KEY (server secret)
- UNICARE_TURNSTILE_SITE_KEY (public widget identifier)
- UNICARE_TURNSTILE_SECRET_KEY (server secret)
- UNICARE_CONTACT_LIVE=1 only after setup is complete

See the [mail activation checklist](docs/mail-activation.md) for DNS and delivery verification. No host-wide verification challenge is needed. The browser only loads Turnstile on the active contact page, and the contact CSP alone allows that provider. The endpoint accepts only canonical same-origin JSON, checks the one-time action/hostname-bound Turnstile token, limits request size, and throttles locally to six attempts per edge client per minute. The throttling counter is per function instance, not a global quota. Consider a provider-side rate limit restricted to this one form endpoint for higher-traffic production use. The site sends a fixed, branded customer confirmation only after the team enquiry is accepted. The confirmation does not include any enquiry text, and a separate idempotency key and per-recipient cap limit duplicate or unwanted receipts. A failed confirmation does not cause the original enquiry to be sent again. A successful API result means provider acceptance, not independently verified inbox delivery. Do not use this general form for medical information, insurance or national IDs, records, or emergencies. Provider secrets never belong in the checkout.

### Optional verified account recovery

Password recovery is off by default. Enable it only on the canonical production
host after confirming the separate `info@unicareegy.com` mailbox receives and
sends mail, and that your Resend sending domain authorizes the exact
`UniCare <info@unicareegy.com>` From address. Set verified production secrets
privately in Vercel: `RESEND_API_KEY`, `UNICARE_RECOVERY_SECRET` (at least 32
cryptographically random characters), and then `UNICARE_RECOVERY_LIVE=1`.
Redeploy and run a real mail round-trip with an approved test account before
announcing the feature.

Existing demo accounts have no inferred email addresses. Once enabled, eligible self-registered patients and doctors see
Profile → Account security → Add recovery email. The user must re-enter
the current password and verify control of the inbox. The login page reset
requires both the demo username and verified email. Reset revokes all sessions.
Shared seeded demo accounts, administrators and managed roles cannot enroll.
