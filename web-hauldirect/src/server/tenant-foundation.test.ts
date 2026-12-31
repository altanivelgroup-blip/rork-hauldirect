import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { FieldValue, FsDoc, Tx } from "@/server/store";

const mock = vi.hoisted(() => ({ check: vi.fn(), account: vi.fn(), tx: vi.fn(), list: vi.fn() }));
vi.mock("@/server/tenant-sandbox", () => ({ verifyTenantSandboxIdentity: mock.check, tenantSandboxAccount: mock.account, withSandboxTx: mock.tx, listSandboxDocs: mock.list, sandboxEnabled: () => process.env.HD_TENANT_FOUNDATION_ENABLED === "true" && process.env.VERCEL_ENV !== "production" }));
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
        queryEqual: async (c,field,value,limit=100) => [...snapshot.entries()].filter(([k,v]) => k.startsWith(c+"/") && v.fields[field]===value).map(([,v])=>v).slice(0,limit),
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
    expect(records.get("hdTenantIdentityV1/alpha-owner")?.fields).toMatchObject({tenantId:"alpha",uid:"alpha-owner",role:"owner"});
    expect(writes).toHaveLength(5);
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

describe("tenant draft API boundary",()=>{
  async function call(token:string|undefined,tenant:string,method="GET",params="",body?:unknown){
    const {handleTenantPilot}=await import("./tenant-pilot-api");
    return handleTenantPilot(new Request("https://test.invalid/api/tenant/pilot?tenant="+encodeURIComponent(tenant)+"&resource=draft-loads"+params,{
      method,headers:{...(token?{authorization:"Bearer "+token}:{}),...(body!==undefined?{"content-type":"application/json"}:{})},
      ...(body!==undefined?{body:JSON.stringify(body)}:{})
    }));
  }
  async function create(t:string,owner:string,title:string) {
    const r=await call(owner,t,"POST","",{action:"create",title});
    expect(r.status).toBe(201);
    return (await r.json()).id as string;
  }
  async function get(t:string,who:string,id:string) {
    const r=await call(who,t,"GET","&id="+id);expect(r.status).toBe(200);return (await r.json()).load;
  }
  it("disabled, production, missing credentials, or signed-out requests cannot reach datastore",async()=>{
    vi.stubEnv("HD_TENANT_FOUNDATION_ENABLED","false");
    expect((await call("alpha-owner","alpha")).status).toBe(404);
    vi.stubEnv("HD_TENANT_FOUNDATION_ENABLED","true");
    vi.stubEnv("VERCEL_ENV","production");
    expect((await call("alpha-owner","alpha")).status).toBe(404);
    vi.stubEnv("VERCEL_ENV","preview");
    expect((await call(undefined,"alpha")).status).toBe(401);
    mock.account.mockReturnValue(null);
    expect((await call("alpha-owner","alpha")).status).toBe(503);
    expect(mock.tx).not.toHaveBeenCalled();
  });
  it("owners receive own draft lists only; exact IDs and tenant spoofing do not grant access",async()=>{
    await two();
    const a=await create("alpha","alpha-owner","Alpha draft");
    const b=await create("bravo","bravo-owner","Bravo draft");
    const r=await call("alpha-owner","alpha");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toMatchObject({loads:[{id:a,title:"Alpha draft"}],truncated:false});
    expect((await call("alpha-owner","bravo")).status).toBe(403);
    expect((await call("bravo-owner","alpha")).status).toBe(403);
    expect((await call("alpha-owner","alpha","GET","&id="+b)).status).toBe(404);
    expect((await call("bravo-owner","bravo","GET","&id="+a)).status).toBe(404);
    expect((await call("alpha-owner","alpha","GET","&id=bravo~"+b)).status).toBe(422);
  });
  it("rejects cross-tenant mutation, overposting and duplicate query context",async()=>{
    await two(); const b=await create("bravo","bravo-owner","Original");
    const draft=await get("bravo","bravo-owner",b), before=writes.length;
    expect((await call("alpha-owner","bravo","POST","",{action:"rename",id:b,revision:draft.revision,title:"Hijacked"})).status).toBe(403);
    expect((await call("alpha-owner","alpha","POST","",{action:"rename",id:b,revision:draft.revision,title:"Hijacked"})).status).toBe(404);
    expect((await call("alpha-owner","alpha","POST","",{action:"create",title:"Fake",tenantId:"bravo",status:"delivered"})).status).toBe(422);
    expect((await call("alpha-owner","alpha","GET","&tenant=bravo")).status).toBe(422);
    expect((await get("bravo","bravo-owner",b)).title).toBe("Original");
    expect(writes).toHaveLength(before);
  });
  it("driver only sees assigned draft; dispatcher assignment checks tenant, active role and revision",async()=>{
    await two();
    seed(members+"alpha~driver-a",{tenantId:"alpha",uid:"driver-a",role:"driver",active:true});
    seed(members+"alpha~driver-a2",{tenantId:"alpha",uid:"driver-a2",role:"driver",active:true});
    seed(members+"alpha~dispatcher-a",{tenantId:"alpha",uid:"dispatcher-a",role:"dispatcher",active:true});
    seed(members+"bravo~driver-b",{tenantId:"bravo",uid:"driver-b",role:"driver",active:true});
    const a=await create("alpha","dispatcher-a","Draft A");
    await create("alpha","alpha-owner","Unassigned");
    const revision=(await get("alpha","alpha-owner",a)).revision;
    expect((await call("driver-a","alpha","GET","&id="+a)).status).toBe(404);
    expect((await call("driver-a","alpha","POST","",{action:"create",title:"No"})).status).toBe(403);
    expect((await call("dispatcher-a","alpha","POST","",{action:"assign",id:a,revision,driverUid:"driver-b"})).status).toBe(422);
    expect((await call("dispatcher-a","alpha","POST","",{action:"assign",id:a,revision,driverUid:"alpha-owner"})).status).toBe(422);
    expect((await call("dispatcher-a","alpha","POST","",{action:"assign",id:a,revision,driverUid:"driver-a"})).status).toBe(200);
    expect((await (await call("driver-a","alpha")).json()).loads).toMatchObject([{id:a,assignedDriverUid:"driver-a"}]);
    expect((await (await call("driver-a2","alpha")).json()).loads).toEqual([]);
    expect((await call("driver-a2","alpha","GET","&id="+a)).status).toBe(404);
    expect((await call("driver-b","alpha","GET","&id="+a)).status).toBe(403);
    expect((await call("driver-a","alpha","POST","",{action:"rename",id:a,revision,title:"No"})).status).toBe(403);
    expect((await call("alpha-owner","alpha","POST","",{action:"rename",id:a,revision,title:"Old revision"})).status).toBe(409);
    const current=(await get("alpha","alpha-owner",a)).revision;
    expect((await call("alpha-owner","alpha","POST","",{action:"assign",id:a,revision:current,driverUid:"driver-a2"})).status).toBe(200);
    expect((await call("driver-a","alpha","GET","&id="+a)).status).toBe(404);
    expect((await call("driver-a2","alpha","GET","&id="+a)).status).toBe(200);
  });
  it("suspension immediately blocks reads and writes",async()=>{
    await two(); const a=await create("alpha","alpha-owner","Draft A");
    await setTenantStatus(await admin(),"alpha","suspended");
    expect((await call("alpha-owner","alpha","GET","&id="+a)).status).toBe(403);
    expect((await call("alpha-owner","alpha","POST","",{action:"create",title:"Still no"})).status).toBe(403);
    expect((await call("bravo-owner","bravo")).status).toBe(200);
  });
  it("corrupt cross-tenant query results fail closed without leaking content",async()=>{
    await two();
    seed("hdTenantDraftLoadsV1/bravo~corrupt",{tenantId:"alpha",loadId:"corrupt",status:"draft",title:"SECRET",assignedDriverUid:"",driverScope:""});
    const r=await call("alpha-owner","alpha");
    expect(r.status).toBe(404);expect(await r.text()).not.toContain("SECRET");
  });
  it("rejects oversized body and array payloads",async()=>{
    await admit("alpha","alpha-owner");
    expect((await call("alpha-owner","alpha","POST","",{action:"create",title:"x".repeat(9000)})).status).toBe(413);
    expect((await call("alpha-owner","alpha","POST","",["create"])).status).toBe(400);
  });
});

describe("controlled sandbox onboarding HTTP boundary",()=>{
  async function invoke(token:string|undefined,resource:string,body?:unknown,query="") {
    const {handleTenantPilot}=await import("./tenant-pilot-api");
    return handleTenantPilot(new Request("https://test.invalid/api/tenant/pilot?resource="+resource+query,{
      method:body===undefined?"GET":"POST",
      headers:{...(token?{authorization:"Bearer "+token}:{}),...(body!==undefined?{"content-type":"application/json"}:{})},
      ...(body!==undefined?{body:JSON.stringify(body)}:{})
    }));
  }
  const admission={action:"admit",tenantId:"alpha",companyName:"Alpha Trucking",ownerUid:"alpha-owner"};
  it("allows only the platform admin to admit a carrier, and returns isolated registry data",async()=>{
    expect((await invoke(undefined,"admin",admission)).status).toBe(401);
    expect((await invoke("alpha-owner","admin",admission)).status).toBe(403);
    expect((await invoke("admin-uid","admin",{...admission,role:"admin"})).status).toBe(422);
    expect(writes).toHaveLength(0);
    const r=await invoke("admin-uid","admin",admission);
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({tenantId:"alpha",companyName:"Alpha Trucking"});
    expect((await invoke("alpha-owner","admin")).status).toBe(403);
    expect(await (await invoke("admin-uid","admin")).json()).toMatchObject({capacity:{allocatedCount:1,carrierLimit:25},tenants:[{tenantId:"alpha"}]});
    expect((await invoke("alpha-owner","workspace",undefined,"&tenant=alpha")).status).toBe(200);
    expect((await invoke("other-owner","workspace",undefined,"&tenant=alpha")).status).toBe(403);
    expect((await invoke("admin-uid","admin",admission)).status).toBe(409);
  });
  it("keeps admin and truck operations disabled in production",async()=>{
    vi.stubEnv("VERCEL_ENV","production");
    expect((await invoke("admin-uid","admin",admission)).status).toBe(404);
    expect((await invoke("alpha-owner","trucks",{action:"register",unitNumber:"T1"},"&tenant=alpha")).status).toBe(404);
    expect(mock.tx).not.toHaveBeenCalled();
    expect(writes).toHaveLength(0);
  });
  it("enforces the owner-only truck limit and tenant isolation via HTTP",async()=>{
    await two();
    for(let i=0;i<5;i++) expect((await invoke("alpha-owner","trucks",{action:"register",unitNumber:"T"+i},"&tenant=alpha")).status).toBe(201);
    expect((await invoke("alpha-owner","trucks",{action:"register",unitNumber:"T6"},"&tenant=alpha")).status).toBe(409);
    expect((await invoke("alpha-owner","trucks",{action:"register",unitNumber:"T0"},"&tenant=bravo")).status).toBe(403);
    expect((await invoke("bravo-owner","trucks",{action:"register",unitNumber:"T0"},"&tenant=bravo")).status).toBe(201);
    expect((await invoke("bravo-owner","trucks",{action:"register",unitNumber:"T1",tenantId:"alpha"},"&tenant=bravo")).status).toBe(422);
  });
  it("restricts status and capacity changes to platform administration",async()=>{
    await two();
    const body={action:"set-status",tenantId:"alpha",status:"suspended"};
    expect((await invoke("alpha-owner","admin",body)).status).toBe(403);
    expect((await invoke("admin-uid","admin",body,"&tenant=bravo")).status).toBe(422);
    expect((await invoke("admin-uid","admin",body)).status).toBe(200);
    expect((await invoke("alpha-owner","workspace",undefined,"&tenant=alpha")).status).toBe(403);
    expect((await invoke("bravo-owner","workspace",undefined,"&tenant=bravo")).status).toBe(200);
    expect((await invoke("admin-uid","admin",{action:"set-limit",limit:1})).status).toBe(409);
    expect((await invoke("admin-uid","admin",{action:"set-limit",limit:2})).status).toBe(200);
  });
});

describe("controlled driver membership invitations",()=>{
  const invites="hdTenantInvitesV1/";
  function identity(token:string,email:string,verified=true) {
    mock.check.mockImplementation(async raw=>raw===token ? {ok:true,operator:{uid:token,email,emailVerified:verified}} : {ok:true,operator:{uid:raw,email:raw+"@example.test",emailVerified:true}});
  }
  async function call(token:string,t:string,body?:unknown,resource="drivers"){
    const {handleTenantPilot}=await import("./tenant-pilot-api");
    return handleTenantPilot(new Request("https://test.invalid/api/tenant/pilot?resource="+resource+(t?"&tenant="+t:""),{
      method:body===undefined?"GET":"POST",
      headers:{authorization:"Bearer "+token,...(body!==undefined?{"content-type":"application/json"}:{})},
      ...(body!==undefined?{body:JSON.stringify(body)}:{})
    }));
  }
  async function invite(t="alpha",who="alpha-owner",email="driver@example.test"){
    const res=await call(who,t,{action:"invite",email});
    expect(res.status).toBe(201);
    return await res.json() as {inviteId:string,secret:string,expiresAt:number};
  }
  async function accept(secret:string,t="alpha",who="driver") {
    return call(who,t,{action:"accept",secret});
  }
  it("invites, redeems with a verified email, and shows only the tenant's own driver",async()=>{
    await two(); identity("driver","driver@example.test");
    const issued=await invite();
    expect(issued.secret).toMatch(/^[a-f0-9]{64}$/);
    expect(issued.secret).not.toBe(issued.inviteId);
    expect(JSON.stringify([...records])).not.toContain(issued.secret);
    expect((await accept(issued.secret)).status).toBe(201);
    expect(records.get(members+"alpha~driver")?.fields).toMatchObject({tenantId:"alpha",uid:"driver",role:"driver",active:true});
    expect(records.get("hdTenantIdentityV1/driver")?.fields).toMatchObject({tenantId:"alpha",role:"driver"});
    expect(records.get(invites+"alpha~"+issued.inviteId)?.fields.status).toBe("accepted");
    expect((await accept(issued.secret)).status).toBe(404);
    expect(await (await call("alpha-owner","alpha")).json()).toEqual({drivers:[{uid:"driver",email:"driver@example.test",active:true}]});
    expect(await (await call("bravo-owner","bravo")).json()).toEqual({drivers:[]});
    expect((await call("driver","alpha")).status).toBe(403);
    expect(await (await call("driver","",undefined,"membership")).json()).toMatchObject({tenantId:"alpha",role:"driver"});
    expect(await (await call("bravo-owner","",undefined,"membership")).json()).toMatchObject({tenantId:"bravo",role:"owner"});
    expect((await call("driver","bravo",undefined,"membership")).status).toBe(422);
    expect((await call("unknown","",undefined,"membership")).status).toBe(403);
    expect((await call("bravo-owner","alpha")).status).toBe(403);
  });
  it("denies cross-tenant issuance, nonowners, wrong/unverified email, field injection and revocation",async()=>{
    await two(); identity("driver","driver@example.test",false);
    seed(members+"alpha~dispatcher",{tenantId:"alpha",uid:"dispatcher",role:"dispatcher",active:true});
    const before=writes.length;
    expect((await call("bravo-owner","alpha",{action:"invite",email:"driver@example.test"})).status).toBe(403);
    expect((await call("driver","alpha",{action:"invite",email:"driver@example.test"})).status).toBe(403);
    expect((await call("alpha-owner","alpha",{action:"invite",email:"driver@example.test",role:"owner"})).status).toBe(422);
    expect(writes).toHaveLength(before);
    const issued=await invite("alpha","dispatcher");
    expect((await accept(issued.secret)).status).toBe(403);
    identity("driver","wrong@example.test");
    expect((await accept(issued.secret)).status).toBe(404);
    identity("driver","driver@example.test");
    expect((await accept(issued.secret,"bravo")).status).toBe(404);
    expect((await call("bravo-owner","alpha",{action:"revoke",inviteId:issued.inviteId})).status).toBe(403);
    expect((await call("dispatcher","alpha",{action:"revoke",inviteId:issued.inviteId})).status).toBe(200);
    expect((await accept(issued.secret)).status).toBe(404);
    expect(records.get(members+"alpha~driver")).toBeUndefined();
  });
  it("rejects expired invitations and suspended tenants",async()=>{
    await two(); identity("driver","driver@example.test");
    const expired=await invite();
    records.get(invites+"alpha~"+expired.inviteId)!.fields.expiresAt=Date.now()-1;
    expect((await accept(expired.secret)).status).toBe(404);
    const issued=await invite();
    await setTenantStatus(await admin(),"alpha","suspended");
    expect((await accept(issued.secret)).status).toBe(404);
    expect((await call("alpha-owner","alpha",{action:"invite",email:"x@example.test"})).status).toBe(403);
  });
  it("binds one UID only once under competing tenant invitations and blocks existing owner admission",async()=>{
    await two(); identity("driver","driver@example.test");
    const a=await invite(), b=await invite("bravo","bravo-owner");
    const outcomes=await Promise.all([accept(a.secret),accept(b.secret,"bravo")]);
    expect(outcomes.map(r=>r.status).sort()).toEqual([201,409]);
    expect([...records.keys()].filter(k=>k.endsWith("~driver")&&k.startsWith(members))).toHaveLength(1);
    await expect(admit("charlie","driver")).rejects.toMatchObject({code:"identity_already_bound"});
    await expect(admit("delta","alpha-owner")).rejects.toMatchObject({code:"identity_already_bound"});
  });
  it("deactivation denies draft access immediately without affecting another company",async()=>{
    await two(); identity("driver","driver@example.test");
    const issued=await invite(); expect((await accept(issued.secret)).status).toBe(201);
    expect((await call("driver","alpha",undefined,"workspace")).status).toBe(200);
    expect((await call("bravo-owner","bravo",{action:"set-active",uid:"driver",active:false})).status).toBe(404);
    expect((await call("alpha-owner","alpha",{action:"set-active",uid:"alpha-owner",active:false})).status).toBe(404);
    expect((await call("alpha-owner","alpha",{action:"set-active",uid:"driver",active:false})).status).toBe(200);
    expect((await call("driver","alpha",undefined,"workspace")).status).toBe(403);
    expect((await call("driver","alpha",undefined,"draft-loads")).status).toBe(403);
    expect((await call("driver","",undefined,"membership")).status).toBe(403);
    expect((await call("bravo-owner","bravo",undefined,"workspace")).status).toBe(200);
    expect((await call("alpha-owner","alpha",{action:"set-active",uid:"driver",active:true})).status).toBe(200);
    expect((await call("driver","alpha",undefined,"workspace")).status).toBe(200);
  });
  it("does not access the datastore in production",async()=>{
    vi.stubEnv("VERCEL_ENV","production");
    expect((await call("alpha-owner","alpha",{action:"invite",email:"x@example.test"})).status).toBe(404);
    expect((await accept("a".repeat(64))).status).toBe(404);
    expect(mock.tx).not.toHaveBeenCalled();
  });
});
