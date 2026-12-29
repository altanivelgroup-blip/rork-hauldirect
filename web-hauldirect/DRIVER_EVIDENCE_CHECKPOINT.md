# Phase 2 — driver experience and evidence protection

Baseline: PR #6 Phase 2 driver profiles and messaging checkpoint, 112/112 unit tests (reproduced locally). This is a stacked, draft-only change to HaulDirect's self-dispatch fleet workspace, not the legacy customer-request driver inspection or native iOS app.

## What changed
- Driver home uses real assigned fleet records, emphasizes the next pickup/delivery, exposes the existing gated progression and both evidence panels in English/Spanish. Owner home is unchanged.
- Disconnected builder preview accepts actual sample photo files and a handwritten fictional signature using the existing shared evidence controls. Blobs are in tab memory only, scoped to the selected test role and shipment. Switch operator/driver within the same session to review the same evidence; exiting/reloading intentionally discards it. No real authentication, cloud uploads, billing, messages or incident dispatch are invoked by preview evidence.
- Shared photo-first, signature seal, phase separation and maximum 12 photo rules apply to preview and server. Legacy signed-without-photo records retain their existing one supplemental photo rule.
- Fleet server rejects empty, falsely labelled (basic format marker check), oversized or malformed phase/type uploads; records the authenticated uploader on the signature; GET evidence responses are private/no-store and nosniff. Existing assignment recheck remains transactional. A rejected upload following a reassignment may leave an unreferenced private storage object; it never attaches to the shipment. Deliberately do not delete objects during normal evidence updates.

## Validation
- 125/125 Vitest tests passed; TypeScript noEmit passed; credential-free Nitro/Vercel production bundle built locally. No credentials, Firebase writes, Firestore rules, production deployments or changes to VelozOS/Veloz SOS.
- Automated browser walkthrough is provided as `scripts/verify-builder-evidence.mjs` but could not run in this environment: Chromium binary missing. This is not a verified browser/device or live-storage release. Image marker validation is not a full decoder or proof of signature authenticity.

## Review gate
1. Open the disconnected builder preview, Quick Sign In, create a fictional Auto or Freight shipment and assign the sample driver. Open driver workspace and verify only assigned transports are shown.
2. Start to pickup; delivery evidence must be locked. Add sample photo, enter fictional shipper name, draw and save signature. Ensure photo/signature are read-only, then mark picked up.
3. Go back to operator, inspect exact pickup evidence, return to driver, record separate sample delivery photo and receiver signature, mark delivered, then confirm both sealed phases remain visible from operator view.
4. Repeat on mobile/tablet, Spanish, and a second test driver. Verify camera, gallery, pointer/touch, failed uploads and assignment revocation. No actual customer evidence in the preview.
5. Before releasing, explicitly approve a separate live-configured HaulDirect test shipment and verify real Auth, camera, Storage, downstream billing and access from separate accounts. Keep PR #5/#6 and main unmerged; rollback simply abandons this stacked draft branch. Do not modify the Firebase rules or other projects as part of this checkpoint.
