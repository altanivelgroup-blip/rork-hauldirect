# HaulDirect step 10A — isolated tenant foundation

Baseline: production PR #28 (merge beecace118a9d4ce33047c41eab8f51efa166f4b). This increment is intentionally not wired into any route, dashboard, Firebase client, signup or legacy collection. No additional carriers may be onboarded by it. Do not deploy or turn on a multi-tenant pilot until every access path is migrated and verified.

## Guardrails
- Default disabled; future internal preview requires HD_TENANT_FOUNDATION_ENABLED=true AND a deliberately configured server-only HD_PLATFORM_ADMIN_UIDS allowlist of verified Firebase UIDs (not the operator email list).
- Ten allocated carriers total, including suspended ones; five registered trucks per carrier. No release/reuse/delete operations in this increment. These limits are application policy, not Firebase capacity. A later revision must handle legacy truck migration explicitly.
- Registry transaction updates the global allocated count and tenant, owner membership and audit entry together. Truck transaction updates the tenant count, exact namespaced truck and audit entry together. No counter reset/fallback. A missing or corrupt registry stops admission.
- Every scoped operation rechecks active tenant and exact UID membership within its transaction. Owners alone may reserve truck slots. The current production owner role is not platform administration.
- Records are separate V1 collections: hdTenantRegistryV1, hdTenantsV1, hdTenantMembersV1, hdTenantTrucksV1, hdTenantAuditV1. No current records/rules/credentials changed. Audit entries are application append-only, not tamperproof against privileged service-account access.

## Preview provisioning (not executed)
Use a separate HaulDirect test Firebase project or emulator, with explicit test-only service-account configuration. Current server project pinning intentionally rejects other project IDs; a future isolated test harness must keep production credentials out and explicitly configure that project. Do not reuse live Firebase for tests.
Create the founding registry doc once, schemaVersion=1, allocatedCount=0, following a review/backup. Never recreate a missing registry without reconciling its existing tenant records and audit log. Use two synthetic tenants with distinct real test UIDs; no production identity changes.

## Remaining gates before onboarding
1. Inventory every fleet, dispatch, driver, messages, transport requests, evidence/storage, tracking/public links, capacity, billing, maintenance, business-card, and direct Firestore REST endpoint. Legacy operator allowlist and legacy collections are single-carrier, not multi-tenant. Do not add new carrier emails to that allowlist.
2. Bind verified Firebase UID/tenant membership to each request on the server. Evaluate Identity Platform tenant auth and MFA separately; no enabling it or changing billing without approval. Apply least-privilege IAM and scope every query, transaction, file and public link. A tenant ID in a request is never authorization.
3. Add isolated test storage, admin UI, owner-controlled admission/membership lifecycle, tenant-specific branding and invite links, suspend/revoke workflows; verify no route can bypass caps or membership. Integrate trucks with the actual fleet creation path.
4. Test two independent accounts with adversarial IDs, role escalation, suspended sessions, API/file reads/writes, simultaneous final slots, and direct UI routes. The unit tests in this increment do not prove complete endpoint, storage, Firebase emulator or production isolation.
5. Configure monitored spend and usage controls, backups and restore rehearsal, audit retention, rollback, integration credential encryption and per-tenant rate limits. Enable carrier onboarding only after all of the above pass. Preserve the existing production project and deployment until migration is expressly approved.
