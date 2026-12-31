import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { FieldValue, FsDoc, Tx } from "@/server/store";

const mock = vi.hoisted(() => ({ check: vi.fn(), account: vi.fn(), tx: vi.fn(), list: vi.fn() }));
vi.mock("@/server/firebase", () => ({ checkFirebaseIdToken: mock.check, serviceAccount: mock.account }));
vi.mock("@/server/store", () => ({ withTx: mock.tx, fsList: mock.list }));
import { admitTenant, authorizePlatformAdmin, authorizeTenantUser, listTenantRegistry, readTenantWorkspace, registerTenantTruck, setTenantStatus, setCarrierLimit, readCarrierCapacity, TENANT_LIMIT, TRUCK_LIMIT } from "./tenant-foundation";

const registry = "hdTenantRegistryV1/founding";
const tenants = "hdTenantsV1/";
const members = "hdTenantMembersV1/";
const trucks = "hdTenantTrucksV1/";
const audit = "hdTenantAuditV1/";
let records: Map<string, FsDoc>;
let lock: Promise<unknown>;
let writes: string[];
const seed = (path: string, fields: Record<string, FieldValue>) => records.set(path, { id: path.split("/")[1], updateTime: "v1", fields });
const req = (token?: string) => new Request("https://test.invalid/", { headers: token ? { authorization: "Bearer " + token } : {} });
const admin = () => authorizePlatformAdmin(req("admin-uid"));
const user = (name: string) => authorizeTenantUser(req(name));
async function admit(id: string, owner: string) { return admitTenant(await admin(), { tenantId: id, companyName: "Carrier " + id, ownerUid: owner }); }
async function two() { await admit("alpha", "alpha-owner"); await admit("bravo", "bravo-owner"); }

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("HD_TENANT_FOUNDATION_ENABLED", "true");
  vi.stubEnv("HD_PLATFORM_ADMIN_UIDS", "admin-uid");
  vi.stubEnv("HD_OPERATOR_EMAILS", "legacy@example.test");
  records = new Map(); lock = Promise.resolve(); writes = [];
  seed(registry, { schemaVersion: 1, allocatedCount: 0, carrierLimit: TENANT_LIMIT });
  mock.account.mockReturnValue({ project_id: "test-only", client_email: "test", private_key: "not-real" });
  mock.check.mockImplementation(async token => token === "invalid" ? { ok: false } : { ok: true, operator: { uid: token, email: "legacy@example.test" } });
  mock.list.mockImplementation(async (_account, collection) => [...records.entries()].filter(([k]) => k.startsWith(collection + "/")).map(([,v]) => structuredClone(v)));
  // Unit-test fake serializes and atomically commits transactions; does not claim live Firestore testing.
  mock.tx.mockImplementation((_account, run: (tx: Tx) => Promise<unknown>) => {
    const next = lock.then(async () => {
      const snapshot = new Map([...records].map(([k,v]) => [k, structuredClone(v)]));
      const touched: string[] = [];
      const tx: Tx = {
        get: async (c, id) => snapshot.get(c + "/" + id) ?? null,
        queryEqual: async () => { throw Error("unexpected query"); },
        patch: (c, id, fields, revision) => {
          const path = c + "/" + id, old = snapshot.get(path);
          if (!old || old.updateTime !== revision) throw Error("revision");
          snapshot.set(path, { ...old, fields: { ...old.fields, ...fields }, updateTime: old.updateTime + "+" });
          touched.push(path);
        },
        create: (c, id, fields) => {
          const path = c + "/" + id;
          if (snapshot.has(path)) throw Error("exists");
          snapshot.set(path, { id, updateTime: "v1", fields });
          touched.push(path);
        },
      };
      const result = await run(tx);
      records = snapshot; writes.push(...touched);
      return result;
    });
    lock = next.catch(() => undefined);
    return next;
  });
});
afterEach(() => vi.unstubAllEnvs());
describe("disabled by default and verified identity", () => {
  it.each(["", "false", "TRUE"])("disabled switch %s blocks before token or store access", async flag => {
    vi.stubEnv("HD_TENANT_FOUNDATION_ENABLED", flag);
    await expect(admin()).rejects.toMatchObject({ status: 404 });
    await expect(user("alpha-owner")).rejects.toMatchObject({ status: 404 });
    expect(mock.check).not.toHaveBeenCalled(); expect(mock.tx).not.toHaveBeenCalled();
  });
  it("rejects missing and invalid auth", async () => {
    await expect(authorizePlatformAdmin(req())).rejects.toMatchObject({ status: 401 });
    await expect(user("invalid")).rejects.toMatchObject({ status: 401 });
  });
  it("legacy operator email confers no platform authority", async () => {
    await expect(authorizePlatformAdmin(req("legacy-owner"))).rejects.toMatchObject({ code: "platform_admin_required" });
    expect(mock.tx).not.toHaveBeenCalled();
  });
  it("requires configured platform UID and rechecks a revoked admin", async () => {
    const actor = await admin();
    vi.stubEnv("HD_PLATFORM_ADMIN_UIDS", "");
    await expect(admin()).rejects.toMatchObject({ status: 403 });
    await expect(admitTenant(actor, {tenantId:"alpha",companyName:"Alpha",ownerUid:"owner"})).rejects.toMatchObject({ status: 403 });
  });
  it("rejects forged principals", async () => {
    await expect(readTenantWorkspace({ uid: "alpha-owner" } as never, "alpha")).rejects.toMatchObject({ status: 403 });
    await expect(admitTenant({ uid: "admin-uid" } as never, {tenantId:"alpha",companyName:"Alpha",ownerUid:"owner"})).rejects.toMatchObject({ status: 403 });
  });
});
describe("admission and namespaced access", () => {
  it("atomically creates only new V1 records including audit", async () => {
    await admit("alpha", "alpha-owner");
    expect(records.get(registry)?.fields.allocatedCount).toBe(1);
    expect(records.get(members + "alpha~alpha-owner")?.fields).toMatchObject({ tenantId:"alpha", uid:"alpha-owner", role:"owner", active:true });
    expect(writes).toHaveLength(4);
    expect(writes.every(k => k.startsWith("hdTenant"))).toBe(true);
    expect(writes.filter(k => k.startsWith(audit))).toHaveLength(1);
  });
  it("returns correct scoped carrier details and blocks unrelated users in both directions", async () => {
    await two(); const a=await user("alpha-owner"), b=await user("bravo-owner");
    expect(await readTenantWorkspace(a,"alpha")).toMatchObject({ tenantId:"alpha", role:"owner", truckLimit:5 });
    expect(await readTenantWorkspace(b,"bravo")).toMatchObject({ tenantId:"bravo" });
    await expect(readTenantWorkspace(a,"bravo")).rejects.toMatchObject({ status:403 });
    await expect(readTenantWorkspace(b,"alpha")).rejects.toMatchObject({ status:403 });
    await expect(readTenantWorkspace(await user("unknown"),"alpha")).rejects.toMatchObject({ status:403 });
    const before=writes.length;
    await expect(registerTenantTruck(a,"bravo","UNIT-1")).rejects.toMatchObject({ status:403 });
    expect(writes).toHaveLength(before);
  });
  it("fails closed on inactive, mismatched or corrupt membership", async () => {
    await admit("alpha","alpha-owner");
    const a=await user("alpha-owner");
    for (const fields of [
      {tenantId:"bravo",uid:"alpha-owner",role:"owner",active:true},
      {tenantId:"alpha",uid:"someone-else",role:"owner",active:true},
      {tenantId:"alpha",uid:"alpha-owner",role:"owner",active:false},
      {tenantId:"alpha",uid:"alpha-owner",role:"admin",active:true},
    ]) {
      seed(members+"alpha~alpha-owner",fields);
      await expect(readTenantWorkspace(a,"alpha")).rejects.toMatchObject({status:403});
    }
  });
  it("suspension denies even an already authenticated principal without releasing a slot", async () => {
    await two(); const a=await user("alpha-owner"), b=await user("bravo-owner");
    await setTenantStatus(await admin(),"alpha","suspended");
    await expect(readTenantWorkspace(a,"alpha")).rejects.toMatchObject({ status:403 });
    await expect(registerTenantTruck(a,"alpha","1")).rejects.toMatchObject({ status:403 });
    await expect(readTenantWorkspace(b,"bravo")).resolves.toMatchObject({tenantId:"bravo"});
    expect(records.get(registry)?.fields.allocatedCount).toBe(2);
    await setTenantStatus(await admin(),"alpha","active");
    await expect(readTenantWorkspace(a,"alpha")).resolves.toMatchObject({tenantId:"alpha"});
  });
  it("rejects invalid path input and duplicate tenant without allocating capacity", async () => {
    await expect(admit("../bad","owner")).rejects.toMatchObject({status:422});
    await expect(admit("alpha","x/y")).rejects.toMatchObject({status:422});
    await admit("alpha","a");
    await expect(admit("alpha","b")).rejects.toMatchObject({code:"tenant_exists"});
    expect(records.get(registry)?.fields.allocatedCount).toBe(1);
  });
  it.each([undefined, -1, 0.5, 26, "0"])("missing/corrupt count %s is not reset", async value => {
    if (value===undefined) records.delete(registry);
    else seed(registry,{schemaVersion:1,allocatedCount:value,carrierLimit:TENANT_LIMIT});
    await expect(admit("alpha","a")).rejects.toMatchObject({code:"registry_inconsistent"});
    expect(writes).toHaveLength(0);
  });
  it("enforces 25 total slots and serializes concurrent final-slot attempts in the fake", async () => {
    for (let i=0;i<TENANT_LIMIT-1;i++) await admit("carrier-"+i,"owner-"+i);
    const outcomes=await Promise.allSettled([admit("final-a","owner-a"),admit("final-b","owner-b")]);
    expect(outcomes.filter(o=>o.status==="fulfilled")).toHaveLength(1);
    expect(outcomes.filter(o=>o.status==="rejected")).toHaveLength(1);
    expect(records.get(registry)?.fields.allocatedCount).toBe(TENANT_LIMIT);
    expect(await listTenantRegistry(await admin())).toHaveLength(TENANT_LIMIT);
    await expect(admit("extra-carrier","extra-owner")).rejects.toMatchObject({code:"carrier_limit_reached"});
  });
});
describe("administrator-controlled carrier limit", () => {
  it("starts at 25, with 125 registered truck slots across tenants", async () => {
    expect(await readCarrierCapacity(await admin())).toEqual({ carrierLimit:25, allocatedCount:0, reviewedCeiling:25, truckLimit:5 });
    expect(TENANT_LIMIT * TRUCK_LIMIT).toBe(125);
  });
  it("allows only platform admin to tune capacity and audits changes", async () => {
    const a=await admin();
    await expect(setCarrierLimit(await user("carrier-owner") as never, 2)).rejects.toMatchObject({code:"platform_admin_required"});
    await expect(setCarrierLimit(a, 2)).resolves.toMatchObject({carrierLimit:2});
    await admit("alpha","alpha-owner"); await admit("bravo","bravo-owner");
    await expect(admit("charlie","charlie-owner")).rejects.toMatchObject({code:"carrier_limit_reached"});
    expect([...records.values()].some(doc=>doc.fields.action==="carrier_limit.changed")).toBe(true);
    await expect(setCarrierLimit(a, 1)).rejects.toMatchObject({code:"limit_below_allocations"});
    await expect(setCarrierLimit(a, 25)).resolves.toMatchObject({carrierLimit:25});
    await expect(admit("charlie","charlie-owner")).resolves.toMatchObject({tenantId:"charlie"});
  });
  it.each([0, 26, 1.5, "25", null])("rejects invalid or unreviewed limit %s", async value => {
    await expect(setCarrierLimit(await admin(), value)).rejects.toMatchObject({code:"invalid_carrier_limit"});
    expect(writes).toHaveLength(0);
  });
  it("fails closed if configured limit is missing or corrupt", async () => {
    seed(registry,{schemaVersion:1,allocatedCount:0});
    await expect(admit("alpha","owner")).rejects.toMatchObject({code:"registry_inconsistent"});
    await expect(setCarrierLimit(await admin(),25)).rejects.toMatchObject({code:"registry_inconsistent"});
  });
  it("changing capacity and admitting a tenant cannot breach the new policy (serialized fake)", async () => {
    await admit("alpha","alpha-owner");
    const a=await admin();
    const result=await Promise.allSettled([setCarrierLimit(a,1),admit("bravo","bravo-owner")]);
    expect(result[0].status).toBe("fulfilled");
    expect(result[1].status).toBe("rejected");
    expect(await readCarrierCapacity(a)).toMatchObject({carrierLimit:1,allocatedCount:1});
  });
});
describe("truck cap", () => {
  it("enforces five registered trucks individually (same unit number across tenants is valid)", async () => {
    await two(); const a=await user("alpha-owner"), b=await user("bravo-owner");
    for(let i=0;i<TRUCK_LIMIT;i++) await registerTenantTruck(a,"alpha","T-"+i);
    await expect(registerTenantTruck(a,"alpha","T-6")).rejects.toMatchObject({code:"truck_limit_reached"});
    await expect(registerTenantTruck(b,"bravo","T-0")).resolves.toMatchObject({truckCount:1});
    expect(records.get(trucks+"alpha~T-0")?.fields.tenantId).toBe("alpha");
    expect(records.get(trucks+"bravo~T-0")?.fields.tenantId).toBe("bravo");
  });
  it("driver and dispatcher cannot register trucks", async () => {
    await admit("alpha","alpha-owner");
    for (const role of ["driver","dispatcher"]) {
      seed(members+"alpha~"+role,{tenantId:"alpha",uid:role,role,active:true});
      const actor=await user(role);
      await expect(readTenantWorkspace(actor,"alpha")).resolves.toMatchObject({role});
      await expect(registerTenantTruck(actor,"alpha","T-1")).rejects.toMatchObject({status:403});
    }
    expect(records.get(tenants+"alpha")?.fields.truckCount).toBe(0);
  });
  it("normalizes truck numbers; duplicate cannot consume another slot", async () => {
    await admit("alpha","alpha-owner"); const a=await user("alpha-owner");
    await registerTenantTruck(a,"alpha"," unit-1 ");
    await expect(registerTenantTruck(a,"alpha","UNIT-1")).rejects.toMatchObject({code:"truck_exists"});
    expect(records.get(tenants+"alpha")?.fields.truckCount).toBe(1);
  });
  it("serializes simultaneous last-truck attempts in fake; corrupt counter denies", async () => {
    await admit("alpha","alpha-owner"); const a=await user("alpha-owner");
    for (let i=0;i<4;i++) await registerTenantTruck(a,"alpha","T-"+i);
    const outcomes=await Promise.allSettled([registerTenantTruck(a,"alpha","T-4"),registerTenantTruck(a,"alpha","T-5")]);
    expect(outcomes.filter(o=>o.status==="fulfilled")).toHaveLength(1);
    expect(records.get(tenants+"alpha")?.fields.truckCount).toBe(5);
    records.get(tenants+"alpha")!.fields.truckCount=null;
    await expect(registerTenantTruck(a,"alpha","T-6")).rejects.toMatchObject({code:"registry_inconsistent"});
  });
});
