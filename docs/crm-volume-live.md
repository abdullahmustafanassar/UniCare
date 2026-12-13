# Optional private CRM sample records on a deployed UniCare environment
Deploy the accompanying server/UI guard changes first. This sample set is for the
authenticated CRM of the existing demo only: no public listings, login for seeded
accounts, bookable public calendars, real customer data, outgoing email, or real
financial effects. Existing production records are not edited. The dedicated
qa-live- prefix is reserved. The three active demo insurance plan IDs and names
must match the application defaults. Do not copy a real dataset to this process.

1. Verify the guarded deployed commit and run the isolated check locally:
   node worker/crm-volume-import-check.mjs
2. Use the existing target Turso credentials, injected via environment variables
   TURSO_DATABASE_URL and TURSO_AUTH_TOKEN. Never print, commit, or paste them.
   From a trusted operator session run:
   node scripts/load-crm-volume-fixture.mjs --preflight exact-db-host
3. If namespace counts are zero and plans are correct, and the guards are live:
   node scripts/load-crm-volume-fixture.mjs --apply-after-guard-deploy exact-db-host

The apply command constructs rolling future slots and financial snapshots
through the existing booking API in a disposable in-memory database first.
It imports only the transformed sample rows in one remote transactional write
batch. On an early or late failure the whole write batch is rolled back. Replays
after a completed marker are no-ops; a partial or colliding namespace fails.
No target data is deleted or overwritten, and no Vercel redeploy is needed after
the import itself. Replaying this loader does not move old visit dates forward.
Verify CRM dashboards and booking lists, then check public catalog and direct
availability again. An exception with an uncertain network outcome requires
running the read-only preflight before any decision to retry.

## Vercel deployment without direct Turso operator access

The static server-only payload is generated intentionally with
`node scripts/build-crm-volume-payload.mjs` in a fresh Node process. Regenerate if
the first included Cairo date has started. Keep the generated payload outside
the public directory. This separate loading route does not use the CLI.

After deploying the code, set Vercel production environment variable
`UNICARE_CRM_VOLUME_SEED` to `dec13-v1` and ensure the deployment receives it.
The canonical UniCare URL, production environment, migrated database, an
authenticated administrator session, and a same-origin dashboard fetch are
required. Then open the CRM dashboard as an administrator. Unauthenticated,
patient, insurer and preview requests cannot invoke the fixture operation.
Never rely on a crawler or a speculative request to start the import.

Only the authenticated dashboard response exposes the bounded fixture status
and aggregate counts. The normal dashboard remains available if the load is
blocked. There is one in-process attempt and a persistent database marker for
atomic replay protection across processes. If blocked, review the preflight and
correct the cause before attempting again. After the dashboard confirms the
counts, the marker may be removed from the Vercel environment and the deployment
refreshed at operator convenience; the stored fixture rows remain read-only.

An optional one-deployment operator flag, `UNICARE_CRM_SEED_ON_DEPLOY=dec13-v1` in Vercel Production only, warms this fixed synthetic release and the separate Cairo institutional reference directory on the canonical homepage. It does not accept data from the request. Remove the flag after confirming the aggregate-only logs for both imports. Public care listings and actual scheduling do not include either test dataset.
