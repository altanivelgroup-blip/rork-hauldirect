# HaulDirect Phase 3 — separate native driver assignment pilot

Stacked on the protected evidence checkpoint (PR #7). This draft introduces a
**read-only** native-specific endpoint, `GET /api/driver/phase3`. It reads the
same `drivers` and `fleetLoads` records used by the Operator Center, but does
not use the owner-wide fleet snapshot, legacy offers or any Veloz collections.
Existing owner routes, account creation, dispatch, evidence, billing, Driver
web, Firebase/Storage rules and SOS bridge are unchanged.

## Test / release boundary

- Disabled unless Vercel's environment is **preview**, the server switch is
  explicitly `1`, and **both** bounded exact allowlists are configured.
  Production, unset configuration, unknown UID, owner/operator sign-in and
  wrong-project credentials fail closed.
- Server verifies the Firebase ID token, then resolves precisely one active
  test driver by its saved Firebase UID and normalized email. The profile must
  have the existing `dispatch-preview` test marker and a name beginning TEST.
  Duplicate, missing, deactivated, inconsistent or legacy email-only profiles
  do not qualify. Client checks returned UID, email, role/profile and version.
- Only explicitly allowlisted load IDs are fetched. Each must be assigned to
  that exact driver profile, have the existing test marker and creator on the
  operator allowlist. The read rechecks assignment candidates and profile
  active status. The shared owner placeholder is never a mobile identity.
  Read results are a point-in-time view, not a lock on future reassignment.
- Returns route cities, dates, reference, cargo descriptor, stage, and
  pickup/delivery photo counts and signature-recorded/complete flags. No
  contacts, street addresses, VIN, rates, invoices, raw evidence/Storage keys,
  fleet roster or private file access. Evidence flags reflect recorded fields,
  not validation of the actual file bytes or a legal certification.
- No new mutation path. No assignment, offer acceptance, status/evidence
  writes, notifications, wallet, GPS, SOS or automatic billing from this
  endpoint. No request-supplied driver or load selector is accepted.
- Current backend remains a single configured operator fleet. This pilot does
  not add multi-tenant fleet ownership. Do not use for multiple unrelated
  fleets until enforced fleet membership/ownership is reviewed.

## Staged test instructions (not authorized to execute yet)

1. Keep both PRs draft. Review and deploy this exact backend branch only to
   a controlled credential-free preview; verify the new endpoint is disabled.
2. After explicit approval for a connected test environment, prepare two new
   designated HaulDirect-only test driver accounts via the existing Operator
   Drivers screen (`/operator/drivers`), names starting TEST. Use new emails
   and provision new Firebase Auth users — existing-email profiles may have no
   UID and are deliberately rejected. Do not enter credentials in chat.
   For owner-operators, use a separate driver test profile/identity, not
   the owner sign-in or shared `owner` pseudo-driver. Do not migrate existing
   production drivers or change their access for this pilot.
3. Create a designated test truck/load in the authorized test environment.
   The existing authenticated owner `/api/fleet` POST createLoad/addUnit path
   accepts `testRun: "dispatch-preview"`; the normal UI currently does not set
   that marker. Use a controlled owner-authorized setup request after checking
   the fixture payload, not a real shipment and not a client-side role bypass.
   Set auto-send/notifications off. Assign to the exact new driver profile
   via the existing Operator Center controls. A preview setup helper may be
   added in a subsequent checkpoint; never label an actual shipment as test.
4. Set these **branch-scoped Preview-only** server environment values
   (never Production):
   - `HD_DRIVER_PHASE3_ENABLED=1`
   - `HD_DRIVER_PHASE3_TEST_UIDS=<exact Firebase Auth UIDs, comma separated, at most 5>`
   - `HD_DRIVER_PHASE3_TEST_LOAD_IDS=<exact test load document IDs, comma separated, at most 20>`
   Use the existing correct HaulDirect Firebase configuration, only after
   verifying the designated preview and project. Do not weaken rules.
5. Pin the exact verified new deployment hostname in the mobile draft's
   `APPROVED_PHASE3_PREVIEW_ORIGINS`, and configure
   `EXPO_PUBLIC_HAULDIRECT_PHASE3_API_ORIGIN` in that test build. Do not accept
   production aliases, broad domain patterns or redirected requests.
6. On an actual device, sign in as A and B; verify no cross-assignment,
   refresh after owner reassignment, verify deactivation and no owner
   access, confirm the displayed evidence flags against the operator view.
   Verify empty and offline states. No real camera or signatures are captured
   in this phase. Test UI/Expo compatibility before promoting any build.
7. Rollback: remove preview enable flag/allowlists or redeploy prior preview;
   unset client phase3 origin. Close the drafts if not approved. No production
   route or Firebase rule change is necessary.

## Local automated validation

```sh
npx vitest run --config vitest.config.ts
npx vite build
npx tsc --noEmit
# Optional: run actual cross-repo contract against native draft source:
HD_PHASE3_NATIVE_SOURCE_PATH=/absolute/path/to/driver-clone/expo/hauldirect/connection.ts \
  npx vitest run --config vitest.config.ts src/server/driver-phase3.test.ts
```

All auth/Firestore values in automated tests are synthetic/mocked.
The optional contract calls the real backend handler from the actual client
reader through an injected, in-process request boundary. It is not a live
device sign-in or actual Firestore integration. The preview must stay disabled
and IDs blank until the owner approves the controlled test above.
