import { describe, it, expect } from "vitest";
import { authorizePlatformAdmin, authorizeTenantUser, admitTenant, setCarrierLimit, readCarrierCapacity,
  registerTenantTruck, setTenantStatus, TenantError } from "./tenant-foundation";
import { handleTenantPilot } from "./tenant-pilot-api";
import { tenantSandboxAccount, verifyTenantSandboxIdentity, withSandboxTx } from "./tenant-sandbox";
import { checkFirebaseIdToken } from "./firebase";

// Build-only, deliberately excluded from any production execution.
// Never print tokens, passwords, API keys, or raw third-party responses.
const project = "hauldirect-tenant-test-a1";
const branch = "hauldirect-tenant-security-test";
const isLiveBranch = process.env.HD_TENANT_LIVE_CHECK_RUN === "true" && process.env.VERCEL_ENV === "preview" && process.env.VERCEL_GIT_COMMIT_REF === branch
  && process.env.HD_TENANT_TEST_PROJECT_ID === project && process.env.HD_TENANT_FOUNDATION_ENABLED === "true";
const positive = (label: string) => console.log("PHASE10B PASS: " + label);
const assert = (label: string, condition: unknown) => {
  expect(Boolean(condition), label).toBe(true);
  positive(label);
};
type Identity = { uid: string; token: string };
const baseRequest = (token?: string) => new Request("https://sandbox.invalid/", { headers: token ? { authorization: "Bearer " + token } : {} });
async function rejects(label: string, action: () => Promise<unknown>, status: number, code: string) {
  let matched = false;
  try { await action(); } catch(e) { matched = e instanceof TenantError && e.status === status && e.code === code; }
  assert(label, matched);
}
function mandatoryEnv(key: string) {
  const value = process.env[key]; if (!value) throw Error("Missing configuration: " + key); return value;
}
async function identity(method: "signInWithPassword" | "signUp", email: string, password: string): Promise<Identity> {
  const key = mandatoryEnv("HD_TENANT_LIVE_CHECK_WEB_KEY");
  const res = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:" + method + "?key=" + encodeURIComponent(key), {
    method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({email,password,returnSecureToken:true}),
  });
  if (!res.ok) throw Error("Sandbox Firebase identity " + method + " failed: HTTP " + res.status);
  const {localId,idToken} = await res.json() as {localId?: string;idToken?:string};
  if (!localId || !idToken) throw Error("Incomplete sandbox identity");
  const account = tenantSandboxAccount();
  if (!account) throw Error("Sandbox credential rejected");
  const checked = await verifyTenantSandboxIdentity(idToken,account);
  if (!checked.ok || checked.operator.uid !== localId) throw Error("Sandbox identity project mismatch");
  return {uid:localId,token:idToken};
}
async function api(label:string, token:string | undefined, tenant:string, resource:string, status:number,
  body?:Record<string, unknown>, id?:string, code?:string) {
  const q=new URLSearchParams({tenant,resource}); if(id) q.set("id",id);
  const headers: Record<string,string> = {};
  if(token) headers.authorization="Bearer "+token;
  if(body) headers["content-type"]="application/json";
  const res=await handleTenantPilot(new Request("https://sandbox.invalid/api/tenant/pilot?"+q,{
    method:body?"POST":"GET", headers, ...(body?{body:JSON.stringify(body)}:{})}));
  const value=await res.json() as {code?:string;role?:string;tenantId?:string;companyName?:string;id?:string;
    load?:{id:string;revision:string;assignedDriverUid:string};loads?:{id:string;title:string}[]};
  assert(label+" HTTP "+status,res.status===status && (!code||value.code===code));
  return value;
}

describe.skipIf(!isLiveBranch)("Phase 10B live isolated Firebase (no mocks)",()=>{
  it("secure connection and live two-carrier isolation, admission limits and truck capacity",async()=>{
    const rawCredential=process.env.HD_TENANT_TEST_SERVICE_ACCOUNT;
    assert("service-account secret present",typeof rawCredential==="string" && rawCredential.length>0);
    let parsedCredential: Record<string,unknown> | null=null;
    try { parsedCredential=JSON.parse(rawCredential ?? "") as Record<string,unknown>; } catch {}
    assert("service-account secret is an unwrapped JSON object",!!parsedCredential && typeof parsedCredential==="object" && !Array.isArray(parsedCredential));
    assert("service-account JSON matches dedicated Firebase project",parsedCredential?.project_id===project);
    assert("service-account email matches the restricted sandbox identity",parsedCredential?.client_email==="hauldirect-tenant-test@hauldirect-tenant-test-a1.iam.gserviceaccount.com");
    assert("service-account private key is PEM format",typeof parsedCredential?.private_key==="string" && parsedCredential.private_key.startsWith("-----BEGIN PRIVATE KEY-----"));
    const account=tenantSandboxAccount();
    assert("exact sandbox service-account project",account?.project_id===project && account.client_email==="hauldirect-tenant-test@hauldirect-tenant-test-a1.iam.gserviceaccount.com");
    if (!account) throw Error("No sandbox account");
    const adminIdentity=await identity("signInWithPassword","phase10b-test-admin@hauldirect.example",mandatoryEnv("HD_TENANT_LIVE_CHECK_ADMIN_PASSWORD"));
    const admin=await authorizePlatformAdmin(baseRequest(adminIdentity.token));
    positive("real sandbox administrator token verified");
    const initial=await readCarrierCapacity(admin);
    assert("live Firestore connection, founding registry and 25/5 caps",initial.allocatedCount===0 && initial.carrierLimit===25 && initial.truckLimit===5 && initial.reviewedCeiling===25);
    // Nonzero allocations are an intentional hard stop, preventing destructive reruns.
    const existing=await withSandboxTx(account, async tx => await tx.get("hdTenantRegistryV1","founding"));
    assert("registry schema and empty baseline",existing?.fields.schemaVersion===1 && existing.fields.allocatedCount===0);
    const productionCheck=await checkFirebaseIdToken(adminIdentity.token);
    assert("sandbox Firebase token rejected by legacy production verifier",!productionCheck.ok && productionCheck.reason==="wrong_project");
    await rejects("carrier limit above reviewed ceiling denied",()=>setCarrierLimit(admin,26),422,"invalid_carrier_limit");
    let capChanged=false;
    try {
      const run=crypto.randomUUID().slice(0,8);
      const sign=async(role:string)=>identity("signUp","phase10b-"+run+"-"+role+"@hauldirect.example",crypto.randomUUID()+crypto.randomUUID()+"Aa!9");
      const [a,b,da,db]=await Promise.all([sign("alpha-owner"),sign("bravo-owner"),sign("alpha-driver"),sign("bravo-driver")]);
      assert("four independent signed Firebase identities",new Set([a.uid,b.uid,da.uid,db.uid]).size===4);
      const A="qa-alpha-"+run,B="qa-bravo-"+run;
      await setCarrierLimit(admin,2);capChanged=true;
      await admitTenant(admin,{tenantId:A,companyName:"Synthetic carrier Alpha",ownerUid:a.uid});
      await admitTenant(admin,{tenantId:B,companyName:"Synthetic carrier Bravo",ownerUid:b.uid});
      await rejects("carrier admission above live configured limit denied",()=>admitTenant(admin,{tenantId:"qa-overflow-"+run,companyName:"Synthetic overflow",ownerUid:b.uid}),409,"carrier_limit_reached");
      await rejects("limit cannot be reduced below allocations",()=>setCarrierLimit(admin,1),409,"limit_below_allocations");
      // Explicit synthetic fixture: the production driver/member onboarding API does not yet exist.
      await withSandboxTx(account,async tx=>{
        const av=await tx.get("hdTenantsV1",A),bv=await tx.get("hdTenantsV1",B);
        if(av?.fields.tenantId!==A||bv?.fields.tenantId!==B)throw Error("Fixture tenant mismatch");
        tx.create("hdTenantMembersV1",A+"~"+da.uid,{tenantId:A,uid:da.uid,role:"driver",active:true});
        tx.create("hdTenantMembersV1",B+"~"+db.uid,{tenantId:B,uid:db.uid,role:"driver",active:true});
      });
      positive("synthetic driver memberships seeded in exact sandbox only");
      const userA=await authorizeTenantUser(baseRequest(a.token));
      const userB=await authorizeTenantUser(baseRequest(b.token));
      await rejects("carrier owner cannot access platform admin",()=>authorizePlatformAdmin(baseRequest(a.token)),403,"platform_admin_required");
      await rejects("carrier B cannot register truck in A",()=>registerTenantTruck(userB,A,"FOREIGN"),403,"tenant_membership_required");
      for(let i=1;i<=5;i++) await registerTenantTruck(userA,A,"QA"+i);
      await rejects("sixth truck refused by live transaction",()=>registerTenantTruck(userA,A,"QA6"),409,"truck_limit_reached");
      const aw=await api("owner A reads own workspace",a.token,A,"workspace",200);
      const bw=await api("owner B reads own workspace",b.token,B,"workspace",200);
      assert("independent company and roles",aw.tenantId===A && bw.tenantId===B && aw.role==="owner" && bw.role==="owner" && aw.companyName!==bw.companyName);
      await api("A cannot read B workspace",a.token,B,"workspace",403,undefined,undefined,"tenant_membership_required");
      await api("B cannot read A workspace",b.token,A,"workspace",403,undefined,undefined,"tenant_membership_required");
      await api("unauthenticated API",undefined,A,"workspace",401,undefined,undefined,"signed_out");
      await api("invalid bearer token", "invalid",A,"workspace",401,undefined,undefined,"invalid_session");
      const al=await api("A creates draft",a.token,A,"draft-loads",201,{action:"create",title:"Alpha synthetic shipment"});
      const bl=await api("B creates draft",b.token,B,"draft-loads",201,{action:"create",title:"Bravo synthetic shipment"});
      if(!al.id||!bl.id) throw Error("Missing draft IDs");
      const aid=al.id,bid=bl.id;
      const la=await api("A lists drafts",a.token,A,"draft-loads",200);
      const lb=await api("B lists drafts",b.token,B,"draft-loads",200);
      assert("tenant lists each return exactly their own draft",la.loads?.length===1&&la.loads[0].id===aid&&lb.loads?.length===1&&lb.loads[0].id===bid);
      await api("A cannot read B list",a.token,B,"draft-loads",403,undefined,undefined,"tenant_membership_required");
      await api("A cannot read B ID via A namespace",a.token,A,"draft-loads",404,undefined,bid,"load_not_found");
      await api("B cannot read A ID",b.token,B,"draft-loads",404,undefined,aid,"load_not_found");
      const ar=await api("A reads own draft",a.token,A,"draft-loads",200,undefined,aid);
      const br=await api("B reads own draft",b.token,B,"draft-loads",200,undefined,bid);
      if(!ar.load||!br.load) throw Error("Draft revision missing");
      const aRev=ar.load.revision,bRev=br.load.revision;
      await api("A cannot edit B tenant",a.token,B,"draft-loads",403,{action:"rename",id:bid,revision:bRev,title:"No"},undefined,"tenant_membership_required");
      await api("A cannot assign B driver",a.token,A,"draft-loads",422,{action:"assign",id:aid,revision:aRev,driverUid:db.uid},undefined,"driver_not_in_tenant");
      const none=await api("Unassigned driver sees no drafts",da.token,A,"draft-loads",200);
      assert("driver list initially empty",none.loads?.length===0);
      await api("A assigns own driver",a.token,A,"draft-loads",200,{action:"assign",id:aid,revision:aRev,driverUid:da.uid});
      await api("B assigns own driver",b.token,B,"draft-loads",200,{action:"assign",id:bid,revision:bRev,driverUid:db.uid});
      await api("stale revision rejected after assignment",a.token,A,"draft-loads",409,{action:"rename",id:aid,revision:aRev,title:"Stale"},undefined,"stale_load_revision");
      const dla=await api("driver A lists assigned drafts",da.token,A,"draft-loads",200);
      const dlb=await api("driver B lists assigned drafts",db.token,B,"draft-loads",200);
      assert("driver lists contain only their assigned shipment",dla.loads?.length===1&&dla.loads[0].id===aid&&dlb.loads?.length===1&&dlb.loads[0].id===bid);
      await api("driver A cannot read B tenant",da.token,B,"draft-loads",403,undefined,undefined,"tenant_membership_required");
      await api("driver cannot create draft",da.token,A,"draft-loads",403,{action:"create",title:"Forbidden"},undefined,"tenant_membership_required");
      const direct=await fetch("https://firestore.googleapis.com/v1/projects/"+project+"/databases/(default)/documents/hdTenantsV1/"+A,
        {headers:{authorization:"Bearer "+a.token}});
      assert("Firebase client token cannot read Firestore directly",direct.status===403);
      const write=await fetch("https://firestore.googleapis.com/v1/projects/"+project+"/databases/(default)/documents/hdTenantsV1/"+A+"?updateMask.fieldPaths=companyName",
        {method:"PATCH",headers:{authorization:"Bearer "+a.token,"content-type":"application/json"},body:JSON.stringify({fields:{companyName:{stringValue:"Synthetic carrier Alpha"}}})});
      assert("Firebase client token cannot write Firestore directly",write.status===403);
      await setTenantStatus(admin,A,"suspended");
      try{await api("suspended tenant rejects existing owner token",a.token,A,"workspace",403,undefined,undefined,"tenant_membership_required");}
      finally{await setTenantStatus(admin,A,"active");}
      const final=await readCarrierCapacity(admin);
      assert("live registry contains exactly two synthetic carriers",final.allocatedCount===2&&final.carrierLimit===2);
    } finally {
      if(capChanged){const restored=await setCarrierLimit(admin,25);assert("restored the original 25-carrier limit",restored.carrierLimit===25);}
    }
    positive("LIVE VERIFICATION COMPLETE (draft API only; messages, operational shipment and actual fleet migration excluded)");
  },180000);
});
