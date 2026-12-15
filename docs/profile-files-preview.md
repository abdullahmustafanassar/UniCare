# UniCare profile document pilot

The Reports & documents tab includes a multi-file wizard on the isolated loopback Worker. Any authenticated account can put test files on its own profile, including patients, doctors, employees and organisation staff. Existing sample uploads are unchanged. The owner alone can list and download the files. No clinical contents, object keys or download links are shared with uploaders or the CMS.

Patients can grant or revoke upload-only access for the doctor or the facility associated with a specific attended visit. Access expires after 30 days; the uploader must still match the doctor account or the facility’s current manager mapping, the patient and the facility must be active, and the booking must remain attended. Only report and lab categories are offered for another profile. A revocation blocks future uploads and does not remove files already on the patient’s profile. Patient grant, revocation, uploads and downloads are logged. The test UI shows eligible visit references instead of searching patient accounts.

The Worker requires an explicit preview flag, a private `PROFILE_FILES_BUCKET` R2-compatible binding, and a loopback host. The existing Vercel entry point does not expose the pilot API. It accepts only an exact synthetic PDF, at most five files per batch, and uses a separate `synthetic/` key prefix and distinct metadata records. Run `npm run build && node worker/profile-files-check.mjs` for the R2-compatible in-memory and SQLite test; no cloud bucket or real data is accessed.

## Production release gate

Do not enable the demo for real records. A production release needs a dedicated private R2 bucket and cost/region review, separated staging and production applications/accounts/data, a quarantine workflow with scanning before a file can be downloaded, approved file-type and size policies, cleanup and reconciliation after timeouts, enforceable limits under concurrent uploads, lifecycle/retention and deletion policy, and operational ownership and auditing approved for medical documents. It must also bind care-team grants to the verified workforce and encounter model for production, with authorization and metadata commits atomic under revocation. No production storage, legal compliance, live upload, malware scanner or patient data migration is claimed here.

References: [Cloudflare Workers R2 binding](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/) · [OWASP File Upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).

### File screening boundary (not mounted)

The internal `screenAndStoreProfileFile` helper tests the quarantine-to-release
boundary. Provide separate private storage adapters and a trusted HTTPS scanner.
The scanner must authenticate the service credential, scan the raw submitted
bytes using current definitions, independently compute SHA-256, and return
HTTP 204 with `x-scan-verdict: clean` and matching `x-content-sha256` only for a
clean result. Do not substitute a public scanning site. Do not put patient
identifiers or filenames in scanner requests or infrastructure logs.

Do not mount the helper until the application atomically records authorization
and a released object reference with its digest. Downloads must look up a
committed reference and reauthorize the current session, never rely solely on
an object existing. Add reconciliation for abandoned objects, immutable object
writes and retry-safe handling, file format validation, access audits, and
approved retention before accepting real files. The previously deployed preview
does not use this helper and remains synthetic-only.
