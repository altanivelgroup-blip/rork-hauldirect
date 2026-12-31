// Phase 10A: deliberately NOT wired to legacy fleet routes or public signup.
// The legacy HaulDirect workspace continues to operate unchanged.
import { checkFirebaseIdToken, serviceAccount } from "@/server/firebase";
import { type FsDoc, type Tx, withTx, fsList } from "@/server/store";

type Account = NonNullable<ReturnType<typeof serviceAccount>>;
export const TENANT_LIMIT = 25;
// Default and reviewed ceiling are both 25. The administrator can tune the launch
// limit below this ceiling; a future expansion above 25 needs another capacity review.
export const REVIEWED_TENANT_CEILING = 25;
export const TRUCK_LIMIT = 5;
const C = {
  registry: "hdTenantRegistryV1", tenants: "hdTenantsV1",
  members: "hdTenantMembersV1", trucks: "hdTenantTrucksV1", audit: "hdTenantAuditV1",
} as const;
const REGISTRY = "founding";
const tenantPattern = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const uidPattern = /^[A-Za-z0-9_-]{1,128}$/;
const unitPattern = /^[A-Z0-9][A-Z0-9-]{0,29}$/;
type Role = "owner" | "dispatcher" | "driver";
const adminBrand: unique symbol = Symbol("verified platform administrator");
const userBrand: unique symbol = Symbol("verified tenant user");
type Admin = { readonly [adminBrand]: true; readonly uid: string; readonly account: Account };
type User = { readonly [userBrand]: true; readonly uid: string; readonly account: Account };

export class TenantError extends Error {
  constructor(readonly code: string, readonly status: number) { super(code); }
}
function reject(code: string, status = 403): never { throw new TenantError(code, status); }
function tenantId(value: unknown): string {
  if (typeof value !== "string" || !tenantPattern.test(value)) reject("invalid_tenant", 422);
  return value;
}
function uid(value: unknown): string {
  if (typeof value !== "string" || !uidPattern.test(value)) reject("invalid_uid", 422);
  return value;
}
function company(value: unknown): string {
  if (typeof value !== "string" || value.trim().length < 2 || value.trim().length > 80 || /[\u0000-\u001f\u007f]/.test(value)) reject("invalid_company", 422);
  return value.trim();
}
function unit(value: unknown): string {
  if (typeof value !== "string" || !unitPattern.test(value.trim().toUpperCase())) reject("invalid_truck", 422);
  return value.trim().toUpperCase();
}
function counter(doc: FsDoc | null, key: string, limit: number): number {
  const n = doc?.fields[key];
  // Missing/corrupt counters must never silently reset capacity.
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > limit) reject("registry_inconsistent", 503);
  return n;
}
function registryCapacity(doc: FsDoc | null): { limit: number; allocated: number } {
  if (!doc || doc.fields.schemaVersion !== 1) reject("registry_inconsistent", 503);
  const limit = counter(doc, "carrierLimit", REVIEWED_TENANT_CEILING);
  if (limit < 1) reject("registry_inconsistent", 503);
  return { limit, allocated: counter(doc, "allocatedCount", limit) };
}
function enabled() {
  if (process.env.HD_TENANT_FOUNDATION_ENABLED !== "true") reject("tenant_foundation_disabled", 404);
}
async function authenticated(request: Request): Promise<User> {
  enabled();
  const token = /^Bearer\s+([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) reject("signed_out", 401);
  const check = await checkFirebaseIdToken(token);
  if (!check.ok) reject("invalid_session", 401);
  const account = serviceAccount();
  if (!account) reject("tenant_storage_unavailable", 503);
  return { [userBrand]: true, uid: uid(check.operator.uid), account };
}
export async function authorizePlatformAdmin(request: Request): Promise<Admin> {
  const user = await authenticated(request);
  // Deliberately separate from HD_OPERATOR_EMAILS: carrier owners are not platform admins.
  const admins = (process.env.HD_PLATFORM_ADMIN_UIDS ?? "").split(/[,\s]+/).filter(Boolean);
  if (!admins.includes(user.uid)) reject("platform_admin_required");
  return { [adminBrand]: true, uid: user.uid, account: user.account };
}
export async function authorizeTenantUser(request: Request): Promise<User> {
  // Token proof only; every scoped operation still checks live membership.
  return authenticated(request);
}
function assertAdmin(actor: Admin) {
  enabled();
  if (actor?.[adminBrand] !== true || !(process.env.HD_PLATFORM_ADMIN_UIDS ?? "").split(/[,\s]+/).includes(actor.uid)) reject("platform_admin_required");
}
function assertUser(actor: User) {
  enabled();
  if (actor?.[userBrand] !== true) reject("tenant_membership_required");
}
function memberId(t: string, u: string) { return t + "~" + u; }
function truckId(t: string, u: string) { return t + "~" + u; }
function audit(tx: Tx, actor: string, t: string, action: string, subject: string) {
  tx.create(C.audit, crypto.randomUUID(), { tenantId: t, actorUid: actor, action, subject, occurredAt: new Date().toISOString() });
}
function verifyTenant(doc: FsDoc | null, t: string): FsDoc {
  if (!doc || doc.id !== t || doc.fields.tenantId !== t) reject("tenant_membership_required");
  if (doc.fields.status !== "active" && doc.fields.status !== "suspended") reject("registry_inconsistent", 503);
  return doc;
}
async function scoped(tx: Tx, actor: User, t: string, roles: readonly Role[]) {
  const tenant = verifyTenant(await tx.get(C.tenants, t), t);
  const membership = await tx.get(C.members, memberId(t, actor.uid));
  const role = membership?.fields.role;
  if (!membership || membership.id !== memberId(t, actor.uid) || membership.fields.tenantId !== t ||
      membership.fields.uid !== actor.uid || membership.fields.active !== true ||
      !roles.includes(role as Role) || tenant.fields.status !== "active") reject("tenant_membership_required");
  return { tenant, role: role as Role };
}

// No automatic bootstrap. Provision the empty registry explicitly in a dedicated non-production
// project after audit. A missing registry is an error, never a reset or bypass.
export async function admitTenant(actor: Admin, input: { tenantId: unknown; companyName: unknown; ownerUid: unknown }) {
  assertAdmin(actor);
  const t = tenantId(input.tenantId), name = company(input.companyName), owner = uid(input.ownerUid);
  return withTx(actor.account, async tx => {
    const registry = await tx.get(C.registry, REGISTRY);
    if (!registry) reject("registry_inconsistent", 503);
    const { limit, allocated } = registryCapacity(registry);
    if (allocated >= limit) reject("carrier_limit_reached", 409);
    const existing = await tx.get(C.tenants, t);
    const member = await tx.get(C.members, memberId(t, owner));
    if (existing || member) reject("tenant_exists", 409);
    tx.patch(C.registry, REGISTRY, { allocatedCount: allocated + 1 }, registry.updateTime);
    tx.create(C.tenants, t, { tenantId: t, companyName: name, status: "active", truckCount: 0, createdAt: new Date().toISOString() });
    tx.create(C.members, memberId(t, owner), { tenantId: t, uid: owner, role: "owner", active: true });
    audit(tx, actor.uid, t, "tenant.admitted", t);
    return { tenantId: t, companyName: name, status: "active" as const, truckCount: 0 };
  });
}
// Keep configuration and admission on the same transaction document, so changing
// the cap cannot race a concurrent carrier admission. Never reduce below allocations.
export async function setCarrierLimit(actor: Admin, requested: unknown) {
  assertAdmin(actor);
  if (typeof requested !== "number" || !Number.isSafeInteger(requested) || requested < 1 || requested > REVIEWED_TENANT_CEILING) reject("invalid_carrier_limit", 422);
  return withTx(actor.account, async tx => {
    const registry = await tx.get(C.registry, REGISTRY);
    if (!registry) reject("registry_inconsistent", 503);
    const { limit, allocated } = registryCapacity(registry);
    if (requested < allocated) reject("limit_below_allocations", 409);
    if (requested !== limit) {
      tx.patch(C.registry, REGISTRY, { carrierLimit: requested }, registry.updateTime);
      audit(tx, actor.uid, "platform", "carrier_limit.changed", String(limit) + "->" + String(requested));
    }
    return { carrierLimit: requested, allocatedCount: allocated, reviewedCeiling: REVIEWED_TENANT_CEILING };
  });
}
export async function readCarrierCapacity(actor: Admin) {
  assertAdmin(actor);
  return withTx(actor.account, async tx => {
    const { limit, allocated } = registryCapacity(await tx.get(C.registry, REGISTRY));
    return { carrierLimit: limit, allocatedCount: allocated, reviewedCeiling: REVIEWED_TENANT_CEILING, truckLimit: TRUCK_LIMIT };
  });
}
export async function setTenantStatus(actor: Admin, rawId: unknown, status: unknown) {
  assertAdmin(actor);
  const t = tenantId(rawId);
  if (status !== "active" && status !== "suspended") reject("invalid_status", 422);
  return withTx(actor.account, async tx => {
    const doc = verifyTenant(await tx.get(C.tenants, t), t);
    if (doc.fields.status === status) return;
    tx.patch(C.tenants, t, { status }, doc.updateTime);
    audit(tx, actor.uid, t, "tenant." + status, t);
  });
}
export async function listTenantRegistry(actor: Admin) {
  assertAdmin(actor);
  // Registry reads are informational, never used to authorize or reserve capacity.
  const docs = await fsList(actor.account, C.tenants, REVIEWED_TENANT_CEILING + 1);
  if (docs.length > REVIEWED_TENANT_CEILING) reject("registry_inconsistent", 503);
  return docs.map(doc => {
    verifyTenant(doc, tenantId(doc.id));
    return { tenantId: doc.id, companyName: company(doc.fields.companyName), truckCount: counter(doc, "truckCount", TRUCK_LIMIT), status: doc.fields.status as "active" | "suspended" };
  });
}
export async function readTenantWorkspace(actor: User, rawId: unknown) {
  assertUser(actor);
  const t = tenantId(rawId);
  return withTx(actor.account, async tx => {
    const { tenant, role } = await scoped(tx, actor, t, ["owner", "dispatcher", "driver"]);
    return { tenantId: t, companyName: company(tenant.fields.companyName), role, truckCount: counter(tenant, "truckCount", TRUCK_LIMIT), truckLimit: TRUCK_LIMIT };
  });
}
// Reserve a REAL registry truck slot, not a client-side counter. Existing legacy trucks are NOT
// counted or migrated by this foundation. Future fleet creation must use the same atomic path.
export async function registerTenantTruck(actor: User, rawId: unknown, rawUnit: unknown) {
  assertUser(actor);
  const t = tenantId(rawId), number = unit(rawUnit);
  return withTx(actor.account, async tx => {
    const { tenant } = await scoped(tx, actor, t, ["owner"]);
    const count = counter(tenant, "truckCount", TRUCK_LIMIT);
    if (count >= TRUCK_LIMIT) reject("truck_limit_reached", 409);
    if (await tx.get(C.trucks, truckId(t, number))) reject("truck_exists", 409);
    tx.patch(C.tenants, t, { truckCount: count + 1 }, tenant.updateTime);
    tx.create(C.trucks, truckId(t, number), { tenantId: t, unitNumber: number, active: true });
    audit(tx, actor.uid, t, "truck.registered", number);
    return { tenantId: t, unitNumber: number, truckCount: count + 1 };
  });
}
