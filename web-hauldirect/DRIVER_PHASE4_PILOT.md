# HaulDirect Phase 4 — protected evidence pilot

This draft is stacked on Phase 3. The normal operator and driver flows, existing Firestore rules, billing, notifications and SOS integrations are unchanged. **No live transport or deployment approval is implied.** The endpoint defaults to disabled and is restricted to Vercel preview, never production or development. All verification to date is synthetic/offline.

## Contract and isolation

- `GET /api/driver/phase4`: authenticated, minimized assigned test-shipment snapshot with server revision and controls.
- `POST /api/driver/phase4`: explicit next-stage transition or multipart JPEG/PNG evidence. Exact revision, authenticated driver identity, active unique UID/email-bound profile, test marker, owner-created test shipment and exact UID/load allowlists are mandatory. Recheck identity/assignment and revision transactionally before mutation. No marketplace, invoices, auto-send, messages, GPS or SOS calls.
- Booked → en route → pickup photo(s) → shipper signature → in transit → delivery photo(s) → receiver signature → delivered. No driver signature is required. Signed records cannot be edited through this endpoint. Unrecognized or malformed metadata is held rather than rewritten. Existing signed records lacking a photo need operator review.
- Private server-generated keys, create-only storage with generation precondition, uploader identity and server timestamp. Before signing/advancing, re-read required evidence. JPEG/PNG format, dimensions and PDF-library ingestion are checked, not full JPEG decoding, source authenticity or legal validation. Per-image max 1.7 MB; up to 12 photos per stage; combined PDF budget 3.5 MB source/3.8 MB output. A large document may need review rather than generating a partial PDF.
- `GET /api/driver/phase4?id=...&document=pickup|delivery`: assigned eligible test driver only, corresponding stage completed, files verified, authorization and revision rechecked. Actual image-bearing BOL/POD PDFs marked TEST RECORD — NOT FOR LIVE TRANSPORT; private no-store response. No document email, payment or public sharing.
- Failed/ambiguous transactions can leave an unreferenced private object. Never delete evidence automatically on uncertain commit. A future audited cleanup can reconcile truly unreferenced test objects.

## Verification and release hold

`HD_DRIVER_PHASE4_ENABLED` is blank by default, and both phase switches, exact UID/load allowlists and an authorized preview-only account are required. Do not enable on production; do not reuse existing live identities/data. Phase 4 setup is deferred until the final integrated build; enable only after explicit authorization, using dedicated test fixtures. Disable Phase 4 switch for immediate rollback; no data deletion. Restore prior test branch if needed. Full backend tests use mocks and synthetic images; optional cross-repository tests use the actual native HTTP client against the actual handler in-process. Physical camera, signature pad, installed app, real network/auth/storage and operator visibility are not yet certified. No native binaries built. Keep both PRs draft, do not merge or promote until integrated tests pass.
