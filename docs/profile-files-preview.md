# UniCare profile document pilot

The Reports & documents tab includes a multi-file wizard on the isolated loopback Worker. Any authenticated account can put test files on its own profile, including patients, doctors, employees and organisation staff. Existing sample uploads are unchanged. The owner alone can list and download the files. No clinical contents, object keys or download links are shared with uploaders or the CMS.

Patients can grant or revoke upload-only access for the doctor or the facility associated with a specific attended visit. Access expires after 30 days; the uploader must still match the doctor account or the facility’s current manager mapping, the patient and the facility must be active, and the booking must remain attended. Only report and lab categories are offered for another profile. A revocation blocks future uploads and does not remove files already on the patient’s profile. Patient grant, revocation, uploads and downloads are logged. The test UI shows eligible visit references instead of searching patient accounts.

The Worker requires an explicit preview flag, a private `PROFILE_FILES_BUCKET` R2-compatible binding, and a loopback host. The existing Vercel entry point does not expose the pilot API. It accepts only an exact synthetic PDF, at most five files per batch, and uses a separate `synthetic/` key prefix and distinct metadata records. Run `npm run build && node worker/profile-files-check.mjs` for the R2-compatible in-memory and SQLite test; no cloud bucket or real data is accessed.

## Production release gate

Do not enable the demo for real records. A production release needs a dedicated private R2 bucket and cost/region review, separated staging and production applications/accounts/data, a quarantine workflow with scanning before a file can be downloaded, approved file-type and size policies, cleanup and reconciliation after timeouts, enforceable limits under concurrent uploads, lifecycle/retention and deletion policy, and operational ownership and auditing approved for medical documents. It must also bind care-team grants to the verified workforce and encounter model for production, with authorization and metadata commits atomic under revocation. No production storage, legal compliance, live upload, malware scanner or patient data migration is claimed here.

References: [Cloudflare Workers R2 binding](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/) · [OWASP File Upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).

### Owner deletion and retry (synthetic preview only)

The file owner can choose **Delete test file** and confirm. An authenticated same-origin request first hides the file and removes filename and category from its database record, recording one audit event; only then does it remove the associated private storage bytes. If storage or the final acknowledgement fails, only the owner sees **Retry file cleanup**. The retry is safe if storage already deleted the object. Other patients, care-team uploaders and admins cannot delete someone else's file. A new download fails as soon as deletion is recorded; bytes already delivered before deletion cannot be recalled.

### Expiry and scheduled deletion (synthetic preview only)

Synthetic documents become inaccessible in the signed-in file list and download API 24 hours after upload, even if maintenance is late. The Worker has an internal event handler (not an HTTP endpoint). No schedule or production setting is added. It only runs when both strict preview switches, `PROFILE_FILES_PREVIEW` and `PROFILE_FILES_MAINTENANCE_PREVIEW`, are true, `PRODUCTION` is not true, and both the database and a dedicated private synthetic bucket are bound. This candidate does not enable a deployment under either preview branch.

Each invocation changes at most 25 expired records into minimal tombstones in audited atomic batches, then attempts cleanup of at most 25 due tombstones (including previously interrupted owner deletes). It deletes only the `synthetic/<document UUID>` key associated with a pending record. A failure leaves the record hidden and retries after five minutes; a missing object is an idempotent successful delete. Test coverage includes read cutoff before any sweep, inactive and production guards, absence of a maintenance HTTP endpoint, failure and retry, batch caps, exact-key deletion, and no duplicate expiry audit event.

Do not apply this test policy to real records. Production still needs an approved retention policy and deployed scheduler, orphan reconciliation, recovery and backup erasure, audit/tombstone retention and legal-hold decisions, concurrent request and revocation safeguards, and production quarantine/scanner wiring and access verification. The public Vercel API stays disabled.

### Ambiguous write receipts (synthetic preview only)

If an attempted object write fails or the final database acknowledgement is lost, rollback first tries to claim the absent metadata row with a pending maintenance marker. A committed row wins and its bytes are not deleted. A staged object whose immediate delete fails is hidden and remains queued for the preview sweep. This is not general orphan discovery: abrupt termination before a marker is saved and unavailable database access still need offline reconciliation. No deployed schedule, storage binding, production behavior, or policy is added.

### Explicit MIME-only test mode (local preview only)

Set `PROFILE_FILES_MIME_PREVIEW=true` as a Boolean binding in the private loopback test environment, in addition to the existing preview flag and emulator bucket. Do not use real records. Without the extra flag, the original exact-fixture PDF mode remains unchanged. The UI accepts PDF, PNG, JPG and JPEG in both languages. It sends one file per request with a 2 MiB raw file limit and a 3 MiB bounded JSON body (five selections maximum, sent sequentially); after a partial failure, completed files are not sent again by the wizard. The Worker derives the MIME type from bytes, requires a matching extension, and serves approved formats as authenticated attachments with no-store and nosniff. Existing patient grants and cleanup remain in force. Signature checks identify format, not malware or complete structural validity. No malware scanner is part of this mode. Browser failure after an acknowledged storage write may still need server-side idempotency to avoid duplicate retries. The public Vercel API still returns 404; this branch cannot deploy automatically.

### Private R2 transport candidate (not enabled)

The separate Node/Vercel transport candidate in `worker/profile-private-r2.mjs` signs requests for the existing EU private bucket only, under a dedicated production object prefix. It accepts generated document UUIDs only; PUT cannot overwrite an object, request retries are off, requests time out, and individual objects are capped at 2 MiB. Supply bucket-scoped credentials through deployment secrets, never through client assets or source. The Vercel adapter remains default-off and accepts only the canonical host, with both explicit opt-in and a valid private bucket binding. Fake-transport tests verify signing and request constraints without contacting R2.

Before enabling: reconcile crash-interrupted reservations and deletes, configure per-profile reservations if higher concurrency is needed, check actual account-wide headroom, configure a bounded retention policy approved for real documents, and verify live credentials, private storage, and canonical-host access using isolated synthetic accounts. R2 free quantities are shared across account activity and are not a hard spending cap. The Vercel route remains disabled until those checks are closed.
