# HaulDirect Driver — independent Firebase identity pilot

This separate Firebase Cloud Functions codebase is stacked on the Phase 6
checkpoint; it does not change the Operator web app, Vercel deployment, existing
Firebase rules, VelozOS, Veloz SOS or native APK. No real customer or shipment
data is accessed by this endpoint. The deployed identity endpoint reads only one exact allowed driver's
identity, twice, and does not write anything. The additional assignment
function below remains a separately gated draft.

## Scope and release hold
- Function: `hauldirectDriverIdentity`, region `us-central1`, project pinned to
  `hauldirect-16e5a`. The HTTPS network endpoint is intentionally reachable
  by mobile clients. It is NOT an anonymous identity or Firestore API.
- The runtime must report the correct Firebase project. The flag must be
  explicitly enabled with exact designated test-driver and excluded-operator
  UIDs. Default disabled, deny all unexpected methods, query selectors,
  unknown UIDs, operators and wrong-project tokens.
- Firebase Admin SDK verifies the ID token including revocation. An exact,
  unique active test driver must have matching UID and normalized email with
  `name` starting TEST and `testRun=dispatch-preview`. Unavailable or
  ambiguous data is held, not repaired.
- Successful payload is a versioned minimal identity and
  `operationsEnabled:false`; no shipments, evidence, messages, GPS, dispatch,
  invoices, payments, or profile mutation. The current APK is NOT supported
  by this independent endpoint yet. This is the identity transport checkpoint,
  not a finished Phase 6 migration.
- Runtime credentials are Google Application Default Credentials. Do not
  download another service account key, paste a private key, commit tokens,
  or widen Firestore rules. The function uses a separate codebase and does not
  include any rules, hosting, indexes or storage config.
- `minInstances=0`, `maxInstances=1`, short timeout. Blaze deployment may
  incur usage/build/storage cost. No deployment or billing changes without
  explicit owner approval. Check existing runtime IAM permissions before any
  changes; never grant blanket owner/editor just to make a test succeed.

## Local verification
From the repository root:
```sh
cd firebase-driver-api
npm ci
npm test
node --check index.js
node -e "require('./index.js')"
```
The test suite uses synthetic identities and dependencies; no network calls,
Firebase mutations or device claims are included. The local test environment
may use a newer Node version; deploy runtime is pinned to Node 22.

## Connected test (authorization required)
1. Verify HaulDirect Firebase project and intended Google account with the
   Firebase CLI. Check the project has Blaze and inspect existing functions.
   Use a clean checkout of this exact branch only.
2. Use `firebase-driver-api/.env.hauldirect-16e5a` locally (gitignored).
   Copy the example, set `HD_DRIVER_IDENTITY_ENABLED=1`, the dedicated
   driver UID in `HD_DRIVER_IDENTITY_TEST_UIDS`, and the separate operator
   UID in `HD_DRIVER_IDENTITY_EXCLUDED_UIDS`. Never put passwords or
   service-account keys in these files. Confirm the test profile exists and
   matches. Keep all existing Vercel pilot flags disabled.
3. Deploy ONLY the named independent function after explicit approval:
```sh
npx firebase-tools deploy --only functions:hauldirect-driver-pilot:hauldirectDriverIdentity --project hauldirect-16e5a --config firebase.json
```
   If deployment requests a changed billing plan, wider IAM role, deletion
   of another function, unrelated resource creation, or a different project,
   stop and review. Do not deploy all functions or Firestore rules.
4. GET the exact HTTPS URL reported by the CLI without authentication; expect
   401 when enabled. Sign in directly to Firebase using the approved driver's
   password on their own device, use the resulting ID token as an Authorization
   header to GET the function, and display only the status, verified UID, role,
   and operationsEnabled value. Never log or share ID/refresh tokens.
   Test the separate operator and incorrect/missing token: expect rejection.
5. Only after live identity succeeds, migrate the existing Phase 3/4/5
   contracts to dedicated Firebase functions, verify equivalent security and
   real test fixture behavior, then pin the stable driver API in the separate
   native repo. Do not rebuild the APK until the independent operational
   contract and device preflight pass.
6. Rollback by setting the identity flag to 0 and redeploying just this
   function, or remove only this function after the owner authorizes deletion.
   No data deletion and no changes to production Vercel or Firebase rules.

## Independent Phase 3 assignment checkpoint (draft, not deployed)

The successful live identity checkpoint is commit `b37d59e06d794a8619c65e9e02776841ed055de0`.
The additional `hauldirectDriverAssignments` HTTPS function ports the approved
Phase 3 read-only projection from Phase 6 commit
`7cd694cef939addb195a55890c084e0275833d6f` without editing the web handler or
the already verified identity function. It uses the same Firebase ID token,
revocation and exact profile gate; an independent flag and fixture allowlist
are mandatory. A second identity check and fresh load read deny observed
reassignment, revocation, deactivation and deletion. It reads only explicitly
allowed `fleetLoads` documents marked `testRun=dispatch-preview` and created
by the explicitly configured test operator email, assigned to the unique test
driver profile. No native transport change, customer data, broad queries,
writes, evidence files, messages, GPS, billing or other project is involved.
No real fixture is created automatically.

- Keep `HD_DRIVER_ASSIGNMENTS_ENABLED=0` until explicit authorization for
  dedicated, synthetic shipment fixtures and their exact IDs.
- Separate settings: `HD_DRIVER_ASSIGNMENT_TEST_OPERATOR_EMAIL`,
  `HD_DRIVER_ASSIGNMENT_TEST_LOAD_IDS` (1–20 exact unique IDs). Existing
  identity allow/exclude settings remain required.
- The response uses the existing version 1 `phase3_read_only` native
  projection. The existing native app still uses the protected Vercel
  preflight and must **not** be rebuilt from this checkpoint.
- Offline tests use synthetic fixtures. To verify the actual decoder from the
  separately scoped Driver clone at
  `2823dff9da703bb0cbdd6b030e7ea6f54499b0d4`, specify its checked-out
  `expo/hauldirect/connection.ts`:
  `HD_NATIVE_PHASE6_SOURCE=/absolute/path/to/connection.ts npm test`.
  Without that source, the optional cross-repository test is skipped.
- Review the separate draft and verify credentials, fixture scope and relevant
  function-specific CLI selector before deploying only the new function.
  Never redeploy the working identity or unrelated functions just to migrate
  this endpoint. After deployment, verify disabled/unauthenticated states,
  then empty/assigned/reassigned cases with designated synthetic fixtures only.
- Phase 4 evidence/PDF and Phase 5 message/GPS adapters are not implemented
  here. Keep operational writes disabled, and verify them before an APK build.

### Approved synthetic fixture preparation
The one-shot owner-run script `../tools/create-hauldirect-test-shipment.py`
uses the signed-in Google Cloud CLI account (not a Firebase private key). It
pins `hauldirect-16e5a`, checks the exact active designated driver profile,
then uses Firestore createDocument for exactly
`fleetLoads/test-hd-driver-robert-001`. It never replaces an existing ID.
The fixture is marked TEST/dispatch-preview, zero revenue, no invoice,
no actual pickup/delivery or customer contacts, and autoSend false. No other
collection/document is written. Run with the exact approved test identities
and `--apply` only from the owner's authenticated environment; without
`--apply` the script is a dry run. Verify the reported fixture in Firestore
and set the assignment allowlist to its exact ID only. Do not attach it to a
real truck or run existing production billing actions.
