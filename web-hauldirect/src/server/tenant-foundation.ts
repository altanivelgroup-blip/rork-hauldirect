// Phase 10A: deliberately NOT wired to legacy fleet routes or public signup.
// The legacy HaulDirect workspace continues to operate unchanged.
import { tenantSandboxAccount, sandboxEnabled, verifyTenantSandboxIdentity, withSandboxTx, listSandboxDocs } from "@/server/tenant-sandbox";
import type { FsDoc, Tx } from "@/server/store";

type Account = NonNullable<ReturnType<typeof tenantSandboxAccount>>;
export const TENANT_LIMIT = 25;
// Default and reviewed ceiling are both 25. The administrator can tune the launch
// limit below this ceiling; a future expansion above 25 needs another capacity review.
export const REVIEWED_TENANT_CEILING = 25;
export const TRUCK_LIMIT = 5;
const C = {
  registry: "hdTenantRegistryV1", tenants: "hdTenantsV1",
  members: "hdTenantMembersV1", trucks: "hdTenantTrucksV1", audit: "hdTenantAuditV1", loads: "hdTenantDraftLoadsV1", identities: "hdTenantIdentityV1", invites: "hdTenantInvitesV1",
} as const;
const REGISTRY = "founding";
const tenantPattern = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const uidPattern = /^[A-Za-z0-9_-]{1,128}$/;
const unitPattern = /^[A-Z0-9][A-Z0-9-]{0,29}$/;
type Role = "owner" | "dispatcher" | "driver";
const adminBrand: unique symbol = Symbol("verified platform administrator");
const userBrand: unique symbol = Symbol("verified tenant user");
type Admin = { readonly [adminBrand]: true; readonly uid: string; readonly account: Account };
type User = { readonly [userBrand]: true; readonly uid: string; readonly account: Account; readonly email: string; readonly emailVerified: boolean };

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
  if (!sandboxEnabled()) reject("tenant_foundation_disabled", 404);
}
async function authenticated(request: Request): Promise<User> {
  enabled();
  const token = /^Bearer\s+([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) reject("signed_out", 401);
  const account = tenantSandboxAccount();
  if (!account) reject("tenant_storage_unavailable", 503);
  const check = await verifyTenantSandboxIdentity(token, account);
  if (!check.ok) reject("invalid_session", 401);
  return { [userBrand]: true, uid: uid(check.operator.uid), account, email: check.operator.email, emailVerified: check.operator.emailVerified === true };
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
// All new memberships reserve a single global UID document. The existing-member
// lookup also fails closed for older sandbox fixtures without an identity record.
async function requireUnboundIdentity(tx: Tx, u: string) {
  const identity = await tx.get(C.identities, u);
  const existing = await tx.queryEqual(C.members, "uid", u, 1);
  if (identity || existing.length) reject("identity_already_bound", 409);
}
function bindIdentity(tx: Tx, t:string, u:string, role:Role) {
  tx.create(C.identities,u,{tenantId:t,uid:u,role});
}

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
  return withSandboxTx(actor.account, async tx => {
    const registry = await tx.get(C.registry, REGISTRY);
    if (!registry) reject("registry_inconsistent", 503);
    const { limit, allocated } = registryCapacity(registry);
    if (allocated >= limit) reject("carrier_limit_reached", 409);
    const existing = await tx.get(C.tenants, t);
    const member = await tx.get(C.members, memberId(t, owner));
    if (existing || member) reject("tenant_exists", 409);
    await requireUnboundIdentity(tx, owner);
    tx.patch(C.registry, REGISTRY, { allocatedCount: allocated + 1 }, registry.updateTime);
    tx.create(C.tenants, t, { tenantId: t, companyName: name, status: "active", truckCount: 0, createdAt: new Date().toISOString() });
    tx.create(C.members, memberId(t, owner), { tenantId: t, uid: owner, role: "owner", active: true });
    bindIdentity(tx,t,owner,"owner");
    audit(tx, actor.uid, t, "tenant.admitted", t);
    return { tenantId: t, companyName: name, status: "active" as const, truckCount: 0 };
  });
}
// Keep configuration and admission on the same transaction document, so changing
// the cap cannot race a concurrent carrier admission. Never reduce below allocations.
export async function setCarrierLimit(actor: Admin, requested: unknown) {
  assertAdmin(actor);
  if (typeof requested !== "number" || !Number.isSafeInteger(requested) || requested < 1 || requested > REVIEWED_TENANT_CEILING) reject("invalid_carrier_limit", 422);
  return withSandboxTx(actor.account, async tx => {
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
  return withSandboxTx(actor.account, async tx => {
    const { limit, allocated } = registryCapacity(await tx.get(C.registry, REGISTRY));
    return { carrierLimit: limit, allocatedCount: allocated, reviewedCeiling: REVIEWED_TENANT_CEILING, truckLimit: TRUCK_LIMIT };
  });
}
export async function setTenantStatus(actor: Admin, rawId: unknown, status: unknown) {
  assertAdmin(actor);
  const t = tenantId(rawId);
  if (status !== "active" && status !== "suspended") reject("invalid_status", 422);
  return withSandboxTx(actor.account, async tx => {
    const doc = verifyTenant(await tx.get(C.tenants, t), t);
    if (doc.fields.status === status) return;
    tx.patch(C.tenants, t, { status }, doc.updateTime);
    audit(tx, actor.uid, t, "tenant." + status, t);
  });
}
export async function listTenantRegistry(actor: Admin) {
  assertAdmin(actor);
  // Registry reads are informational, never used to authorize or reserve capacity.
  const docs = await listSandboxDocs(actor.account, C.tenants, REVIEWED_TENANT_CEILING + 1);
  if (docs.length > REVIEWED_TENANT_CEILING) reject("registry_inconsistent", 503);
  return docs.map(doc => {
    verifyTenant(doc, tenantId(doc.id));
    return { tenantId: doc.id, companyName: company(doc.fields.companyName), truckCount: counter(doc, "truckCount", TRUCK_LIMIT), status: doc.fields.status as "active" | "suspended" };
  });
}
export async function readTenantWorkspace(actor: User, rawId: unknown) {
  assertUser(actor);
  const t = tenantId(rawId);
  return withSandboxTx(actor.account, async tx => {
    const { tenant, role } = await scoped(tx, actor, t, ["owner", "dispatcher", "driver"]);
    return { tenantId: t, companyName: company(tenant.fields.companyName), role, truckCount: counter(tenant, "truckCount", TRUCK_LIMIT), truckLimit: TRUCK_LIMIT };
  });
}
// Reserve a REAL registry truck slot, not a client-side counter. Existing legacy trucks are NOT
// counted or migrated by this foundation. Future fleet creation must use the same atomic path.
export async function registerTenantTruck(actor: User, rawId: unknown, rawUnit: unknown) {
  assertUser(actor);
  const t = tenantId(rawId), number = unit(rawUnit);
  return withSandboxTx(actor.account, async tx => {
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

// Step 10B first resource: isolated DRAFT transport records. These deliberately
// cannot advance the legacy shipment/evidence lifecycle or touch fleetLoads.
const draftIdPattern = /^[A-Za-z0-9_-]{1,80}$/;
const loadKey = (t:string,id:string) => t+"~"+id;
function draftId(value:unknown):string {
  if(typeof value!=="string" || !draftIdPattern.test(value)) reject("invalid_load_id",422);
  return value;
}
function draftTitle(value:unknown):string {
  if(typeof value!=="string" || value.trim().length<2 || value.trim().length>100 || /[\u0000-\u001f\u007f]/.test(value)) reject("invalid_load_title",422);
  return value.trim();
}
function draftView(doc:FsDoc|null,t:string,id:string,actor:User,role:Role) {
  if(!doc) reject("load_not_found",404);
  const assigned=doc.fields.assignedDriverUid;
  if(doc.id!==loadKey(t,id) || doc.fields.tenantId!==t || doc.fields.loadId!==id ||
    doc.fields.status!=="draft" || typeof assigned!=="string" || (assigned!=="" && !uidPattern.test(assigned)) ||
    doc.fields.driverScope!==(assigned ? memberId(t,assigned):"")) reject("load_not_found",404);
  if(role==="driver" && assigned!==actor.uid) reject("load_not_found",404);
  return { id, title:draftTitle(doc.fields.title), status:"draft" as const, assignedDriverUid:assigned, revision:doc.updateTime };
}
export async function readTenantDraftLoads(actor:User,rawId:unknown,rawLoadId?:unknown) {
  assertUser(actor);
  const t=tenantId(rawId);
  const id=rawLoadId===undefined?undefined:draftId(rawLoadId);
  return withSandboxTx(actor.account,async tx=>{
    const {role}=await scoped(tx,actor,t,["owner","dispatcher","driver"]);
    if(id!==undefined) return {load:draftView(await tx.get(C.loads,loadKey(t,id)),t,id,actor,role)};
    // Firestore query is scoped BEFORE returning records. Driver scope combines
    // tenant+UID; membership and returned records are independently checked.
    const docs=await tx.queryEqual(C.loads,role==="driver"?"driverScope":"tenantId",role==="driver"?memberId(t,actor.uid):t,101);
    const loads=docs.map(doc=>draftView(doc,t,draftId(doc.fields.loadId),actor,role));
    return {loads:loads.slice(0,100),truncated:loads.length>100};
  });
}
export async function createTenantDraftLoad(actor:User,rawId:unknown,title:unknown) {
  assertUser(actor);
  const t=tenantId(rawId), name=draftTitle(title), id=crypto.randomUUID();
  return withSandboxTx(actor.account,async tx=>{
    await scoped(tx,actor,t,["owner","dispatcher"]);
    tx.create(C.loads,loadKey(t,id),{tenantId:t,loadId:id,title:name,status:"draft",assignedDriverUid:"",driverScope:"",createdBy:actor.uid,createdAt:new Date().toISOString()});
    audit(tx,actor.uid,t,"draft_load.created",id);
    return {id,title:name,status:"draft" as const};
  });
}
export async function updateTenantDraftLoad(actor:User,rawId:unknown,rawLoadId:unknown,revision:unknown,change:{title:unknown}|{driverUid:unknown}) {
  assertUser(actor);
  const t=tenantId(rawId), id=draftId(rawLoadId);
  if(typeof revision!=="string" || revision.length===0 || revision.length>128) reject("invalid_load_revision",422);
  return withSandboxTx(actor.account,async tx=>{
    const {role}=await scoped(tx,actor,t,["owner","dispatcher"]);
    const doc=await tx.get(C.loads,loadKey(t,id));
    const existing=draftView(doc,t,id,actor,role);
    if(existing.revision!==revision) reject("stale_load_revision",409);
    if(!doc) reject("load_not_found",404);
    if("title" in change) {
      const title=draftTitle(change.title);
      tx.patch(C.loads,doc.id,{title},doc.updateTime);
      audit(tx,actor.uid,t,"draft_load.renamed",id);
    } else {
      // Owner/dispatcher can assign only an active DRIVER membership in this tenant.
      const driver=change.driverUid===""?"":uid(change.driverUid);
      if(driver) {
        const membership=await tx.get(C.members,memberId(t,driver));
        if(!membership || membership.id!==memberId(t,driver) || membership.fields.tenantId!==t ||
          membership.fields.uid!==driver || membership.fields.role!=="driver" || membership.fields.active!==true) reject("driver_not_in_tenant",422);
      }
      tx.patch(C.loads,doc.id,{assignedDriverUid:driver,driverScope:driver?memberId(t,driver):""},doc.updateTime);
      audit(tx,actor.uid,t,"draft_load.assignment_changed",id);
    }
    return {id,status:"draft" as const};
  });
}

// Controlled driver invitation. Raw secrets are returned only once and never
// persisted; the signed-in driver must prove the exact verified invited email.
const inviteLifetimeMs = 24 * 60 * 60 * 1000;
const secretPattern = /^[a-f0-9]{64}$/;
function inviteEmail(raw:unknown):string {
  if(typeof raw!=="string") reject("invalid_invite_email",422);
  const email=raw.trim().toLowerCase();
  if(email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /[\u0000-\u001f\u007f]/.test(email)) reject("invalid_invite_email",422);
  return email;
}
function hex(bytes:Uint8Array):string { return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join(""); }
async function inviteHash(secret:unknown):Promise<string> {
  if(typeof secret!=="string" || !secretPattern.test(secret)) reject("invalid_invite",422);
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(secret))));
}
function inviteKey(t:string,h:string) { return t+"~"+h; }
function verifiedInvite(doc:FsDoc|null,t:string,h:string) {
  if(!doc || doc.id!==inviteKey(t,h) || doc.fields.tenantId!==t || doc.fields.role!=="driver" || doc.fields.status!=="pending" ||
     typeof doc.fields.expiresAt!=="number" || !Number.isSafeInteger(doc.fields.expiresAt) || doc.fields.expiresAt<=Date.now()) reject("invite_unavailable",404);
  return doc;
}
export async function inviteTenantDriver(actor:User,rawId:unknown,rawEmail:unknown) {
  assertUser(actor);
  const t=tenantId(rawId), email=inviteEmail(rawEmail);
  const secret=hex(crypto.getRandomValues(new Uint8Array(32))), id=await inviteHash(secret);
  const expiresAt=Date.now()+inviteLifetimeMs;
  await withSandboxTx(actor.account,async tx=>{
    await scoped(tx,actor,t,["owner","dispatcher"]);
    tx.create(C.invites,inviteKey(t,id),{tenantId:t,role:"driver",email,status:"pending",expiresAt,createdBy:actor.uid,createdAt:new Date().toISOString()});
    audit(tx,actor.uid,t,"driver.invited",id);
  });
  return {tenantId:t,inviteId:id,secret,expiresAt};
}
export async function acceptTenantDriverInvite(actor:User,rawId:unknown,secret:unknown) {
  assertUser(actor);
  const t=tenantId(rawId), hash=await inviteHash(secret);
  if(!actor.emailVerified) reject("verified_email_required",403);
  return withSandboxTx(actor.account,async tx=>{
    const tenant=verifyTenant(await tx.get(C.tenants,t),t);
    if(tenant.fields.status!=="active") reject("invite_unavailable",404);
    const invite=verifiedInvite(await tx.get(C.invites,inviteKey(t,hash)),t,hash);
    if(invite.fields.email!==inviteEmail(actor.email)) reject("invite_unavailable",404);
    await requireUnboundIdentity(tx,actor.uid);
    tx.create(C.members,memberId(t,actor.uid),{tenantId:t,uid:actor.uid,role:"driver",active:true,email:invite.fields.email});
    bindIdentity(tx,t,actor.uid,"driver");
    tx.patch(C.invites,invite.id,{status:"accepted",acceptedBy:actor.uid,acceptedAt:new Date().toISOString()},invite.updateTime);
    audit(tx,actor.uid,t,"driver.joined",actor.uid);
    return {tenantId:t,role:"driver" as const,uid:actor.uid};
  });
}
export async function revokeTenantDriverInvite(actor:User,rawId:unknown,rawInviteId:unknown) {
  assertUser(actor);
  const t=tenantId(rawId);
  if(typeof rawInviteId!=="string"||!secretPattern.test(rawInviteId)) reject("invalid_invite",422);
  return withSandboxTx(actor.account,async tx=>{
    await scoped(tx,actor,t,["owner","dispatcher"]);
    const doc=verifiedInvite(await tx.get(C.invites,inviteKey(t,rawInviteId)),t,rawInviteId);
    tx.patch(C.invites,doc.id,{status:"revoked",revokedBy:actor.uid},doc.updateTime);
    audit(tx,actor.uid,t,"driver.invite_revoked",rawInviteId);
    return {ok:true};
  });
}
export async function setTenantDriverActive(actor:User,rawId:unknown,rawUid:unknown,active:unknown) {
  assertUser(actor);
  const t=tenantId(rawId), driver=uid(rawUid);
  if(typeof active!=="boolean") reject("invalid_active",422);
  return withSandboxTx(actor.account,async tx=>{
    await scoped(tx,actor,t,["owner","dispatcher"]);
    const doc=await tx.get(C.members,memberId(t,driver));
    if(!doc || doc.id!==memberId(t,driver) || doc.fields.tenantId!==t || doc.fields.uid!==driver || doc.fields.role!=="driver" || typeof doc.fields.active!=="boolean") reject("driver_not_in_tenant",404);
    if(doc.fields.active!==active) {
      tx.patch(C.members,doc.id,{active},doc.updateTime);
      audit(tx,actor.uid,t,active?"driver.reactivated":"driver.deactivated",driver);
    }
    return {uid:driver,active};
  });
}
export async function listTenantDrivers(actor:User,rawId:unknown) {
  assertUser(actor);
  const t=tenantId(rawId);
  return withSandboxTx(actor.account,async tx=>{
    await scoped(tx,actor,t,["owner","dispatcher"]);
    // Return only driver membership, never another tenant's data.
    const docs=await tx.queryEqual(C.members,"tenantId",t,101);
    if(docs.length>100) reject("membership_list_limit",503);
    return {drivers:docs.filter(d=>{
      if(d.fields.tenantId!==t || d.id!==memberId(t,uid(d.fields.uid))) reject("membership_inconsistent",503);
      return d.fields.role==="driver";
    }).map(d=>{
      if(typeof d.fields.active!=="boolean") reject("membership_inconsistent",503);
      return {uid:uid(d.fields.uid),email:typeof d.fields.email==="string"?d.fields.email:"",active:d.fields.active};
    })};
  });
}

// Resolve a signed-in user's company from a server-side identity record, not
// from a browser-selected tenant or the legacy operator allowlist.
export async function resolveTenantMembership(actor:User) {
  assertUser(actor);
  return withSandboxTx(actor.account,async tx=>{
    const binding=await tx.get(C.identities,actor.uid);
    if(!binding || binding.id!==actor.uid || binding.fields.uid!==actor.uid) reject("tenant_membership_required");
    const t=tenantId(binding.fields.tenantId);
    const {tenant,role}=await scoped(tx,actor,t,["owner","dispatcher","driver"]);
    if(binding.fields.role!==role) reject("membership_inconsistent",503);
    return {tenantId:t,companyName:company(tenant.fields.companyName),role};
  });
}
