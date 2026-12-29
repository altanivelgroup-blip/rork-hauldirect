# HaulDirect Phase 6 — integration & security checkpoint
Stacked on backend Phase 5 PR #11 (1addbb00a38fb7a17b2830f247fa4666fc471c31) and Driver PR #4 (e38a19b9c3659bb86a76217303786f010139c1b8). The only permitted repositories are HaulDirect and its explicit Driver clone. No changes to VelozOS/Veloz SOS, production deployment, live Firebase, Firebase rules, billing or existing fleet endpoints. Keep all pilot flags blank and drafts unmerged.

## Automated checks
- One shared synthetic database exercises the real owner authorization, create truck, create Auto/Freight shipment, assign driver, Phase 3 read, Phase 4 protected photo/signature, status and private test BOL/POD generation, Phase 5 messages and foreground GPS, and operator snapshot. No external fetch is allowed by the full lifecycle tests. Test both cargo types, no premature status completion, no duplicate or cross-assigned evidence, no load-revision changes for messages/GPS, no invoice/lead writes, old-driver denial after actual owner reassignment, deactivation and disabled production gates.
- Dispatcher hardening: cancel prior refresh when sending or changing selection; a late result cannot replace a newer operation. Strict role, project, assignment, message and GPS envelope checks. Server observation timestamp + local monotonic deadline (minus round-trip time) hides expired coordinates even when a refresh stalls; no lease is exposed. Existing Phase 5 route and feature flags retained.
- Full offline backend suite incl actual native source 252/252; strict web TypeScript; local Vite build. Five browser interaction tests are included but **not certified**: local Chromium executable was unavailable in this workspace. Pure decoder, expiry and operation-coordinator tests passed. No physical device, real network/Firebase, Expo build or test subscription.

Reproduce from the checked-out HaulDirect backend and actual Driver Phase 6 source:
```sh
NATIVE=/absolute/path/to/driver-clone/expo/hauldirect/connection.ts
HD_PHASE3_NATIVE_SOURCE_PATH="$NATIVE" HD_PHASE4_NATIVE_SOURCE_PATH="$NATIVE" HD_PHASE5_NATIVE_SOURCE_PATH="$NATIVE" HD_PHASE6_NATIVE_SOURCE_PATH="$NATIVE" npx vitest run
npx tsc --noEmit
npx vite build
# With a working local Playwright Chromium install:
npx vitest run --config vitest.browser.config.ts
```

## Controlled test plan — explicit connected-environment approval required
1. Review separate Ready preview metadata; confirm disabled routes return 404/no-store in a credential-free environment. Never enable Production. Do not test on live shipments/driver identities or repurpose old fixtures.
2. To test actual Firebase, explicitly choose an isolated test setup. The current API and native authentication are pinned to HaulDirect project hauldirect-16e5a, so a separate Firebase project/emulator requires a separately reviewed test configuration; do not substitute Veloz projects or silently alter the production project. If the owner later expressly authorizes designated fixture writes to an eligible HaulDirect test environment, follow Phase 3/4/5 setup docs with two new test identities, dedicated authorized operator, test-marked auto/freight loads, exact UID and load allowlists, disabled auto-send. Never write to live production records.
3. Verify dedicated HaulDirect EAS project linking (do not use Veloz credentials/project), pin the exact Phase 6 preview, set build origins and approve internal builds separately. No store submission. Android APK for internal device checks; iOS internal device build depends on valid provisioning. If EAS/Expo CLI has missing access or costs, stop and request explicit approval.
4. On a parked Android phone/tablet then iOS/iPad device, use a synthetic load only: confirm eligible identity, signed-out/incorrect credential/offline states; owner assigns; driver checks assignment; deny then allow camera; take synthetic photo, cancel one capture; signature before image blocked; sign as test shipper; verify pickup on dispatcher and watermarked BOL, private OS share; repeat delivery as test receiver; verify delivered/POD, no extra driver signature or invoice. Confirm all existing evidence remains intact after messaging.
5. Send/reply via dispatch test channel; verify no duplicate on manual retry and no wrong-driver message after reassignment. Explicitly grant/deny foreground GPS permission while parked. Confirm recent timestamp and accuracy; stop, background, or capture evidence; test stale point expiry after 90 seconds and no auto-resume. No real customer location or public sharing. Disable all flags and verify rollback before any release decision. Road-map visualization/background GPS not part of this checkpoint.
6. Recheck prior Phase 4/5 PRs intact, no production release or protected-project changes. Do not merge/publish until connected pilot and device acceptance are signed off.

## Rollback
Disable Phase 5, then Phase 4/3 preview switches and clear test origin flags. Stop internal test builds. Preserve synthetic logs/evidence; no automatic deletions or rule changes. Restore previous draft preview only if needed. Production and both Veloz services remain untouched.
