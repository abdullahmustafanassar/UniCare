# Dropzone upload interface

Dropzone.js 5.9.3 is vendored from the official npm archive and served from
UniCare’s origin. Upstream documentation: https://docs.dropzone.dev/.
The vendored JavaScript is the unmodified `package/dist/min/dropzone.min.js`
served with an `.mjs` suffix by the asset pipeline; its MIT license is adjacent.
Verified archive integrity:
`sha512-Azk8kD/2/nJIuVPK+zQ9sjKMRIpRvNyqn9XwbBHNq+iNuSccbJS6hwm1Woy0pMST0erSo0u4j+KJaodndDk4vA==`.

Dropzone handles dragging files into the native chooser's selection. It does
not upload, decode images, create thumbnails, traverse directories, or load
from a CDN. Filenames are rendered as text. The native file dialog stays
available for keyboard and mobile users, or if the Dropzone asset fails.
The wizard keeps category review and sequential submission. Avatars and CMS
covers keep their separate PNG/JPEG limit and existing explicit submit controls.
Existing authenticated routes, consent, MIME-by-content validation, limits
and storage are unchanged.

Run `npm test` for the full regression suite. To exercise the signed-in
browser flows using disposable in-memory fixtures, run
`python worker/dropzone-browser-check.py` after building, with Python
Playwright and Chromium installed; set `CHROMIUM_PATH` for a custom binary.
No live environment, customer records or cloud storage are used.

Optionally run the same signed-in browser suite with `--production-parity`
to exercise the canonical production Worker branches over a loopback-only
fixture. The fixture rewrites its own origin for the Worker; the browser
blocks all off-origin requests, sessions and storage are in memory, and no
production host, R2 or Vercel environment is contacted. This checks persisted
generic document names, private exact-byte downloads, and that partial batches
refresh the saved-file list without requeuing files that were already saved.
It is not a hosted test.
