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
