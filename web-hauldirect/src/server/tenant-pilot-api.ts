import { authorizeTenantUser, authorizePlatformAdmin, admitTenant, listTenantRegistry, readCarrierCapacity, setCarrierLimit, setTenantStatus, registerTenantTruck, inviteTenantDriver, acceptTenantDriverInvite, revokeTenantDriverInvite, setTenantDriverActive, listTenantDrivers, resolveTenantMembership, readTenantWorkspace, readTenantDraftLoads, createTenantDraftLoad, updateTenantDraftLoad, TenantError } from "@/server/tenant-foundation";

const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"cache-control":"no-store","x-content-type-options":"nosniff"}});
const bad=(code:string,status=422):never=>{throw new TenantError(code,status);};
async function payload(request:Request):Promise<Record<string,unknown>> {
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")??"")) bad("invalid_content_type",415);
  const reader=request.body?.getReader();
  if(!reader) return bad("invalid_body",400);
  const decoder=new TextDecoder("utf-8",{fatal:true}); let size=0, text="";
  try {
    while(true) {
      const part=await reader.read();
      if(part.done) break;
      size+=part.value.byteLength;
      if(size>8192) { await reader.cancel().catch(()=>undefined); bad("payload_too_large",413); }
      text+=decoder.decode(part.value,{stream:true});
    }
    text+=decoder.decode();
    const body=JSON.parse(text) as unknown;
    if(!body || typeof body!=="object" || Array.isArray(body)) return bad("invalid_body",400);
    return body as Record<string,unknown>;
  } catch(error) {
    if(error instanceof TenantError) throw error;
    return bad("invalid_body",400);
  } finally { reader.releaseLock(); }
}
function exact(body:Record<string,unknown>,keys:string[]) {
  const actual=Object.keys(body);
  if(actual.length!==keys.length || actual.some(k=>!keys.includes(k))) bad("unexpected_fields");
}
export async function handleTenantPilot(request:Request):Promise<Response> {
  try {
    // This auth path is sandbox-only; the legacy production credential is never used.
    const actor=await authorizeTenantUser(request);
    const q=new URL(request.url).searchParams;
    const tenant=q.get("tenant");
    const resource=q.get("resource")??"workspace";
    if([...q.keys()].some(k=>!["tenant","resource","id"].includes(k)) ||
       ["tenant","resource","id"].some(k=>q.getAll(k).length>1)) bad("invalid_query");
    // Controlled onboarding: no anonymous signup, legacy email allowlist or password handling.
    // Every administration request must pass the separate sandbox platform UID check.
    if(resource==="admin") {
      const admin=await authorizePlatformAdmin(request);
      if(q.has("tenant") || q.has("id")) return bad("invalid_query");
      if(request.method==="GET") return json({capacity:await readCarrierCapacity(admin),tenants:await listTenantRegistry(admin)});
      if(request.method!=="POST") return bad("method_not_allowed",405);
      const body=await payload(request);
      if(body.action==="admit") {
        exact(body,["action","tenantId","companyName","ownerUid"]);
        return json(await admitTenant(admin,{tenantId:body.tenantId,companyName:body.companyName,ownerUid:body.ownerUid}),201);
      }
      if(body.action==="set-status") {
        exact(body,["action","tenantId","status"]);
        await setTenantStatus(admin,body.tenantId,body.status);
        return json({ok:true});
      }
      if(body.action==="set-limit") {
        exact(body,["action","limit"]);
        return json(await setCarrierLimit(admin,body.limit));
      }
      return bad("unknown_action");
    }
    if(resource==="trucks" && request.method==="POST" && !q.has("id")) {
      const body=await payload(request);
      exact(body,["action","unitNumber"]);
      if(body.action!=="register") return bad("unknown_action");
      return json(await registerTenantTruck(actor,tenant,body.unitNumber),201);
    }
    if(resource==="membership" && !q.has("tenant") && !q.has("id") && request.method==="GET") return json(await resolveTenantMembership(actor));
    if(resource==="drivers" && !q.has("id")) {
      if(request.method==="GET") return json(await listTenantDrivers(actor,tenant));
      if(request.method!=="POST") return bad("method_not_allowed",405);
      const body=await payload(request);
      if(body.action==="invite") { exact(body,["action","email"]); return json(await inviteTenantDriver(actor,tenant,body.email),201); }
      if(body.action==="accept") { exact(body,["action","secret"]); return json(await acceptTenantDriverInvite(actor,tenant,body.secret),201); }
      if(body.action==="revoke") { exact(body,["action","inviteId"]); return json(await revokeTenantDriverInvite(actor,tenant,body.inviteId)); }
      if(body.action==="set-active") { exact(body,["action","uid","active"]); return json(await setTenantDriverActive(actor,tenant,body.uid,body.active)); }
      return bad("unknown_action");
    }
    if(request.method==="GET") {
      if(resource==="workspace" && !q.has("id")) return json(await readTenantWorkspace(actor,tenant));
      if(resource==="draft-loads") return json(await readTenantDraftLoads(actor,tenant,q.has("id")?q.get("id"):undefined));
      return bad("unknown_resource");
    }
    if(request.method==="POST" && resource==="draft-loads" && !q.has("id")) {
      const body=await payload(request);
      if(body.action==="create") {exact(body,["action","title"]); return json(await createTenantDraftLoad(actor,tenant,body.title),201);}
      if(body.action==="rename") {exact(body,["action","id","revision","title"]);return json(await updateTenantDraftLoad(actor,tenant,body.id,body.revision,{title:body.title}));}
      if(body.action==="assign") {exact(body,["action","id","revision","driverUid"]);return json(await updateTenantDraftLoad(actor,tenant,body.id,body.revision,{driverUid:body.driverUid}));}
      return bad("unknown_action");
    }
    return bad("method_not_allowed",405);
  } catch(error) {
    if(error instanceof TenantError) return json({ok:false,code:error.code},error.status);
    // Never echo credentials, database errors, document paths, or token contents.
    return json({ok:false,code:"tenant_sandbox_unavailable"},503);
  }
}
