# HaulDirect Phase 10B — live security checkpoint

Status: **PASS — isolated draft-transport boundary, live Firebase**. Not a commercial multi-tenant release.

- Baseline: PR #29 merged inactive; prior 197/197 automated checkpoint (not re-run in this live test).
- Sandbox: `hauldirect-tenant-test-a1`, restricted Cloud Datastore User service account, deployed deny-all direct client rules.
- Preview branch: `hauldirect-tenant-security-test`; tested commit `4e2c5f0d48c50d3ba4eba03250a534973d774f63`.
- Successful Vercel Preview: [deployment logs](https://vercel.com/roberts-projects-13dd17d9/rork-hauldirect/Ds5BccS9F6N4U2934AWj28MG81no). Deployment READY; 1 Vitest test file / 1 test passed, containing 50 asserted checks and three success milestones. Used genuine Firebase ID tokens and real Firestore transactions from the Vercel build environment, exercising the actual API handler in-process (not a mock or direct HTTPS authenticated journey). External deployment smoke test independently checked signed-out response.
- The founding registry started at zero carriers, limit 25 and schema v1; two synthetic carriers were admitted, their distinct owner/driver identities verified, draft records written, owner/driver reads and writes isolated, limit 2 enforced temporarily, five trucks registered for one tenant and sixth denied. The cap was restored to 25. Direct Firebase client reads and writes were denied.
- Closeout: all five synthetic Firebase identities disabled; test-only admin allowlist replaced with an impossible UID, temporary password and client-key values retired, prebuild test trigger removed, archived suite requires explicit future opt-in. Sandbox feature gate set false for closeout; correct branch-specific sandbox credential retained. Synthetic records remain for audit. No production deployment, operational data, Firestore rules, mobile build, VelozOS or Veloz SOS changes.

## Evidence: successful build log checkpoints

- service-account secret present
- service-account secret is an unwrapped JSON object
- service-account JSON matches dedicated Firebase project
- service-account email matches the restricted sandbox identity
- service-account private key is PEM format
- exact sandbox service-account project
- real sandbox administrator token verified
- live Firestore connection, founding registry and 25/5 caps
- registry schema and empty baseline
- sandbox Firebase token rejected by legacy production verifier
- carrier limit above reviewed ceiling denied
- four independent signed Firebase identities
- carrier admission above live configured limit denied
- limit cannot be reduced below allocations
- synthetic driver memberships seeded in exact sandbox only
- carrier owner cannot access platform admin
- carrier B cannot register truck in A
- sixth truck refused by live transaction
- owner A reads own workspace HTTP 200
- owner B reads own workspace HTTP 200
- independent company and roles
- A cannot read B workspace HTTP 403
- B cannot read A workspace HTTP 403
- unauthenticated API HTTP 401
- invalid bearer token HTTP 401
- A creates draft HTTP 201
- B creates draft HTTP 201
- A lists drafts HTTP 200
- B lists drafts HTTP 200
- tenant lists each return exactly their own draft
- A cannot read B list HTTP 403
- A cannot read B ID via A namespace HTTP 404
- B cannot read A ID HTTP 404
- A reads own draft HTTP 200
- B reads own draft HTTP 200
- A cannot edit B tenant HTTP 403
- A cannot assign B driver HTTP 422
- Unassigned driver sees no drafts HTTP 200
- driver list initially empty
- A assigns own driver HTTP 200
- B assigns own driver HTTP 200
- stale revision rejected after assignment HTTP 409
- driver A lists assigned drafts HTTP 200
- driver B lists assigned drafts HTTP 200
- driver lists contain only their assigned shipment
- driver A cannot read B tenant HTTP 403
- driver cannot create draft HTTP 403
- Firebase client token cannot read Firestore directly
- Firebase client token cannot write Firestore directly
- suspended tenant rejects existing owner token HTTP 403
- live registry contains exactly two synthetic carriers
- restored the original 25-carrier limit
- LIVE VERIFICATION COMPLETE (draft API only; messages, operational shipment and actual fleet migration excluded)

## Scope and follow-on gates

This is proof of the isolated draft API and registry, not proof of live tenant isolation for legacy operational shipment, messaging, evidence/storage, branding, actual fleet registration, or public tracking routes. Five-truck and temporary carrier cap denial are verified; 25-carrier ceiling verified and the original cap restored; no 25-carrier load/concurrency stress certification. Keep new tenant onboarding disabled and do not migrate production until these other surfaces are independently scoped and verified.

A mistaken production-project credential was initially supplied as the test-specific secret. The preflight rejected it before Firebase operations and the secret has been replaced with the correct sandbox credential. Historical immutable preview environments may retain the initial secret snapshot; owner should identify and revoke only the mistakenly generated, unused production key using its exact private-key ID. Do not revoke or modify any existing active production credentials without verification.
