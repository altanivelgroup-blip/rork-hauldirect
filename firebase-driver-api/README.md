# HaulDirect Driver — independent Firebase identity pilot

This separate Firebase Cloud Functions codebase is stacked on the Phase 6
checkpoint; it does not change the Operator web app, Vercel deployment, existing
Firebase rules, VelozOS, Veloz SOS or native APK. No real customer or shipment
data is accessed by this endpoint. It reads only one exact allowed driver's
identity, twice, and does not write anything.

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
npx firebase-tools deploy --only functions:hauldirectDriverIdentity --project hauldirect-16e5a --config firebase.json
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
