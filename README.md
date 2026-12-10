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

Use `npm ci` and `npm test` for the Vercel adapter tests in addition to the existing demo checks.
