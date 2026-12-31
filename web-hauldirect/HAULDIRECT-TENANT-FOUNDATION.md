# HaulDirect step 10A — isolated tenant foundation

Baseline: production PR #28 (merge beecace118a9d4ce33047c41eab8f51efa166f4b). Step 10A and the first Step 10B increment include one isolated sandbox-only draft API. Neither increment is wired into a dashboard, Firebase client, signup or legacy collection. No additional carriers may be onboarded by it. Release checkpoint policy: the inactive, sandbox-only foundation may be merged as a closed development checkpoint following exact-build and production-disabled checks. Do not activate tenant onboarding, migrate existing data, connect new routes to legacy workflows, or remove the production-disabled gate until every access path is migrated and verified.

## Guardrails
- Default disabled; test preview requires HD_TENANT_FOUNDATION_ENABLED=true, an exact dedicated sandbox project/account and a deliberately configured server-only HD_PLATFORM_ADMIN_UIDS allowlist of verified sandbox Firebase UIDs (not the operator email list). Production Vercel environments are refused.
- 25 allocated carriers by default, including suspended ones; five registered trucks per carrier (125 theoretical registered trucks, not a load-tested capacity). Platform admins can adjust the carrier limit from 1 to the reviewed ceiling of 25, never below existing allocations. Raising the ceiling requires a further capacity review; no automatic expansion. No release/reuse/delete operations in this increment. These limits are application policy, not Firebase capacity. A later revision must handle legacy truck migration explicitly.
- Registry transaction updates the global allocated count and tenant, owner membership and audit entry together. Truck transaction updates the tenant count, exact namespaced truck and audit entry together. Changing the carrier limit is audited and uses the same registry transaction as admission. No counter reset/fallback. A missing or corrupt registry stops admission.
- Every scoped operation rechecks active tenant and exact UID membership within its transaction. Owners alone may reserve truck slots. The current production owner role is not platform administration.
- Records are separate V1 collections: hdTenantRegistryV1, hdTenantsV1, hdTenantMembersV1, hdTenantTrucksV1, hdTenantAuditV1, hdTenantDraftLoadsV1. No current records/rules/credentials changed. Audit entries are application append-only, not tamperproof against privileged service-account access.

## Preview provisioning (not executed)
Provision a dedicated test Firebase project named hauldirect-tenant-test-<suffix> (1–8 lowercase alphanumeric characters). Set HD_TENANT_TEST_PROJECT_ID and HD_TENANT_TEST_SERVICE_ACCOUNT only in the test environment. The separate sandbox adapter refuses the production project, Veloz projects, mismatched credentials and production environments, and never falls back to FIREBASE_SERVICE_ACCOUNT. The sandbox ID token verifier checks its own audience/issuer/signature. Keep Firestore browser rules deny-all, restrict IAM, and use only synthetic data. No sandbox project or credentials have been provisioned yet.
Create the founding registry doc once, schemaVersion=1, allocatedCount=0, carrierLimit=25, following a review/backup. Never recreate a missing registry without reconciling its existing tenant records and audit log. Use two synthetic tenants with distinct real test UIDs; no production identity changes.

## Remaining gates before onboarding
1. Inventory every fleet, dispatch, driver, messages, transport requests, evidence/storage, tracking/public links, capacity, billing, maintenance, business-card, and direct Firestore REST endpoint. Legacy operator allowlist and legacy collections are single-carrier, not multi-tenant. Do not add new carrier emails to that allowlist.
2. Bind verified Firebase UID/tenant membership to each request on the server. Evaluate Identity Platform tenant auth and MFA separately; no enabling it or changing billing without approval. Apply least-privilege IAM and scope every query, transaction, file and public link. A tenant ID in a request is never authorization.
3. Add isolated test storage, admin UI, owner-controlled admission/membership lifecycle, tenant-specific branding and invite links, suspend/revoke workflows; verify no route can bypass caps or membership. Integrate trucks with the actual fleet creation path.
4. Test two independent accounts with adversarial IDs, role escalation, suspended sessions, API/file reads/writes, simultaneous final slots, and direct UI routes. The unit tests in these increments do not prove complete endpoint, storage, live Firestore/Identity Platform or production isolation.
5. Configure monitored spend and usage controls, backups and restore rehearsal, audit retention, rollback, integration credential encryption and per-tenant rate limits. Enable carrier onboarding only after all of the above pass. Preserve the existing production project and deployment until migration is expressly approved.

## Step 10B-1 — isolated draft transport boundary
- New route GET /api/tenant/pilot?tenant=alpha&resource=workspace or resource=draft-loads; optional id for a single draft. POST draft-loads accepts create (title), rename (id/revision/title) and assign (id/revision/driverUid). Tenant context is validated and derived from server-verified membership, not an email, header role, or payload ownership field. Owner/dispatcher writes only; active driver assignment must belong to that tenant. Draft load records have a server-owned tenantId, namespaced document ID and driverScope. Both Firestore query and returned document membership are validated. Driver queries are constrained to tenant+UID. New structures contain no customer address, payment or evidence.
- Namespaced record ownership is immutable through this API; only draft title or assignment can be changed; stale revision is rejected. No operational status actions, live loads, evidence, photos, integrations, user provisioning or admin UI are connected. No outward side effects.
- The sandbox REST adapter only permits the six V1 collections and approved query fields, pins all URL paths to the explicitly configured non-production project, and rejects returned paths outside it. Transaction writes use create/update preconditions and retry conflicts. Existing legacy store and project credentials remain unchanged. Production token verification still uses the production project pin; sandbox token verification is a separate wrapper.
- Tests exercise HTTP handlers in process, a transaction fake, and the REST adapter with stubbed HTTP. No real Firebase or authenticated browser tests have run. The new API is disabled in production and until sandbox configuration exists.

### Legacy endpoint migration inventory (all remain blocked for new tenant onboarding)
| Access family | Existing routes/modules | Required isolation before launch |
| --- | --- | --- |
| Fleet loads, equipment, billing/profile | /api/fleet, /api/fleet/card, /api/fleet/logo; fleet.ts, billing.ts | scoped tenant queries/transactions, capacity on actual truck add, immutable ownership, tenant billing |
| Field dispatch and requests | /api/operator/jobs, /api/operator/schedule, /api/driver/board, /api/driver/me, /api/operator/me, /api/operator/drivers, /api/requests, /api/availability, /api/request-status; dispatch.ts, firebase.ts | scope both data sources, driver membership/assignment, capacity locks, tenant public intake |
| Messaging | /api/fleet/messages; messages.ts | tenant + load + participant authorization, sender identity, read receipts |
| Tracking | /api/fleet/tracking, /api/track/$token; tracking.ts, dispatch.ts | tenant + active assigned driver, public token scoping/revocation |
| Evidence and storage | /api/files, /api/fleet/file, /api/driver/inspection; quick-evidence.ts, inspection-pdf.ts, fleet.ts, dispatch.ts | tenant-bound object keys, evidence/signature immutability and download ACL, safe cleanup |
| Public card and invoice | /api/public/card/$slug, /api/public/invoice/$id; billing.ts, public-api.ts, card-wallet.ts | tenant-specific slug/token namespaces and file permissions |
| Appearance and maintenance | /api/fleet/appearance, /api/fleet/maintenance; appearance.ts, maintenance.ts | tenant-branded settings, equipment identity, owner permissions |
| Shared system utilities | /api/config, /api/health, /api/vin/$vin, /api/zip/$zip | preserve legacy project configuration; reviewed sandbox-specific client config and usage controls |

Do not whitelist external tenant users in the legacy operator configuration. The existing operational workflows from PR #28 remain unchanged; merging the inactive foundation does not redirect any live access path. Next: provision isolated sandbox with deny-all client rules and least-privilege credentials; two real sandbox identities, API and database concurrency tests; progressively port operational load workflows, evidence and message/storage routes before admin/onboarding.

## Closed-loop release checkpoint
The production operational baseline is PR #28. PR #29 may be merged only as an inactive security foundation; no tenant signup or multi-tenant production operation is approved. Subsequent development starts from main. Sandbox provisioning, real two-carrier isolation tests, endpoint migration, admin UI, branding and integrations remain explicit gates. A successful signed JWT fixture test covers the unchanged production and separate sandbox token audiences. Unit tests are not live load certification.

Historical drafts #6–#15 were reviewed for age and branch divergence from main; they are archived rather than merged blindly. No branch is deleted and no existing deployment is removed. Their exact references remain recoverable for later targeted review if functionality is needed. This archive does not assert every historical feature made it into main.

| PR | Historical scope | Preserved branch | Preserved commit |
| --- | --- | --- | --- |
| #6 | HaulDirect Phase 1 — full-screen Auto and Freight shipment workspace | `feat/hauldirect-phase1-shipment-workspace` | `0899a8b5c81b5a82ff856205b8feb0e6f9e1857d` |
| #7 | HaulDirect Phase 2 — driver experience & evidence protection | `feat/hauldirect-driver-evidence-protection` | `9298545a96831dc441b977725cb9155bb06e6b9e` |
| #8 | HaulDirect SOS secure bridge — sender sandbox | `feat/hauldirect-sos-bridge-sandbox` | `e59a1047b5996a67e6b201a374ec9cfb098848de` |
| #9 | HaulDirect Phase 3 — native driver assignment pilot (read-only) | `feat/hauldirect-phase3-driver-assignments` | `b6ed1a6794602082dddd6183fe16ee940da6bb2f` |
| #10 | Phase 4 — protected driver evidence and test BOL/POD | `feat/hauldirect-phase4-evidence-pilot` | `f72a8dfbbf3de52bb1407909d0c2858efed8d3c5` |
| #11 | Phase 5 — private driver messaging and foreground GPS pilot | `feat/hauldirect-phase5-comms-gps-pilot` | `1addbb00a38fb7a17b2830f247fa4666fc471c31` |
| #12 | Phase 6 — integrated shipment lifecycle and dispatcher security | `feat/hauldirect-phase6-integration` | `7cd694cef939addb195a55890c084e0275833d6f` |
| #13 | HaulDirect Driver: independent Firebase identity pilot | `feat/hauldirect-firebase-driver-identity` | `b37d59e06d794a8619c65e9e02776841ed055de0` |
| #14 | HaulDirect Driver: independent read-only Firebase assignment pilot | `feat/hauldirect-firebase-driver-assignments` | `4fa1569cfb60221fdfbda9fe59be4737698c6c2a` |
| #15 | HaulDirect dispatch: owner edit pencil and visible appearance settings | `feat/hauldirect-dispatch-edit-settings` | `6c9086ec8b7565db0968ba8ee698fe396862f7a1` |

## Controlled onboarding HTTP wiring (next isolated increment)
The existing sandbox-only `/api/tenant/pilot` handler now exposes narrowly scoped
administration and truck registration. These routes use the same disabled-in-production
gate, distinct sandbox credentials and server-side UID verification. There is no
public signup or change to the existing operator allowlist.

| Request | Authorized actor | Result |
| --- | --- | --- |
| GET /api/tenant/pilot?resource=admin | Platform admin | Registry and capacity (informational) |
| POST /api/tenant/pilot?resource=admin, action=admit, tenantId, companyName, ownerUid | Platform admin | Transactional tenant and owner membership |
| POST same resource, action=set-status, tenantId, status | Platform admin | Suspend/reactivate tenant |
| POST same resource, action=set-limit, limit | Platform admin | Update reviewed carrier cap |
| POST /api/tenant/pilot?resource=trucks&tenant=<id>, action=register, unitNumber | Tenant owner | Reserve one of five namespaced truck slots |

The admin must first provision and independently confirm the owner's Firebase UID in
the dedicated sandbox. The endpoint does not create a Firebase Auth identity, send
a password/setup link, verify an email, or accept passwords. An owner registration
in this sandbox is not authorization to enter the production dispatch system.
Driver identity provisioning, dispatcher-managed driver membership, documented
account activation, tenant-scoped logo/profile, actual production fleet association,
and all legacy access-path migrations remain blocked until implemented and verified.
Use synthetic identities only until sandbox access controls and live isolation have
been tested. Do not add outside company emails to the legacy allowlist.
No deployment, environment settings, native app source, existing data or Firebase
rules are changed by this increment.

## Driver membership and controlled invitation boundary
This increment builds on the controlled admin endpoint and the production Spanish
translation baseline from PR #31, without modifying the production operator/driver
endpoints. It adds two sandbox-only collections, hdTenantIdentityV1 for global UID
bindings and hdTenantInvitesV1 for expiring driver invitations. New owner admission
also reserves the identity document in the same transaction. Existing memberships
are checked by UID before any new binding; concurrent admissions share a UID
document create precondition. No identity transfer is implemented.

* An owner or authorized dispatcher can call POST
  /api/tenant/pilot?resource=drivers&tenant=<id> with action=invite and email.
  It returns a 256-bit random secret once; only its SHA-256 hash is persisted
  in the invitation document. Expiration is 24 hours. Never place the secret
  in URLs, logs or public chat; submit it in the authenticated JSON request body.
* A driver with a pre-provisioned sandbox Firebase account must sign in and
  present the secret via action=accept. Only a signed token with the exact
  verified invited email can redeem it. No role is accepted from the request.
  Acceptance creates only a driver membership, binds that UID to one tenant,
  consumes the invitation and adds an audit event in one transaction.
* Owners/dispatchers may list their own drivers, revoke pending invitations
  by inviteId, and deactivate/reactivate only drivers within their own tenant.
  Deactivation denies the sandbox workspace and draft API even with an existing
  token. It never deletes the binding or grants membership to another tenant.
* GET /api/tenant/pilot?resource=membership (no tenant parameter) resolves the
  current sandbox account's tenant and role from the identity record and active
  membership. This is the contract for future server-side mobile routing; existing
  apps do not use it yet.
* The Firebase signature verifier exposes email verification only for the pinned
  sandbox project; production auth keeps its original result shape and project pin.
* Remaining: provision isolated Firebase auth and Firestore, test real verified
  emails and concurrent writes, add secure activation UI and delivery mechanism,
  company profile/logo, rate limits/cleanup and operational data path isolation.
  No new real identities, passwords, email delivery, live app sign-in, or production
  access are enabled. The user-facing invitation UI and actual driver account
  provisioning do not exist yet. Use synthetic data only in the isolated project.
