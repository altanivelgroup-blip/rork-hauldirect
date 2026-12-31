import { checkTenantSandboxToken, serviceAccessToken } from "@/server/firebase";
import { isTenantSandboxProject } from "@/server/tenant-project";
import type { FieldValue, FsDoc, Tx } from "@/server/store";

type Account = { client_email: string; private_key: string; project_id: string };
const allowed = new Set(["hdTenantRegistryV1", "hdTenantsV1", "hdTenantMembersV1", "hdTenantTrucksV1", "hdTenantAuditV1", "hdTenantDraftLoadsV1", "hdTenantIdentityV1", "hdTenantInvitesV1"]);
const idPattern = /^[A-Za-z0-9_~-]{1,220}$/;
export function sandboxEnabled() {
  return process.env.HD_TENANT_FOUNDATION_ENABLED === "true" &&
    process.env.VERCEL_ENV !== "production" && process.env.VERCEL_TARGET_ENV !== "production";
}
export function tenantSandboxAccount(): Account | null {
  if (!sandboxEnabled()) return null;
  const project = process.env.HD_TENANT_TEST_PROJECT_ID;
  if (!isTenantSandboxProject(project)) return null;
  try {
    const a = JSON.parse(process.env.HD_TENANT_TEST_SERVICE_ACCOUNT ?? "") as Partial<Account>;
    if (!a || a.project_id !== project || typeof a.client_email !== "string" ||
        !a.client_email.endsWith("@" + project + ".iam.gserviceaccount.com") ||
        typeof a.private_key !== "string" || !a.private_key.startsWith("-----BEGIN PRIVATE KEY-----")) return null;
    return { client_email: a.client_email, private_key: a.private_key, project_id: project };
  } catch { return null; }
}
function assertAccount(account: Account) {
  const pinned = tenantSandboxAccount();
  if (!pinned || pinned.project_id !== account.project_id || pinned.client_email !== account.client_email || pinned.private_key !== account.private_key) {
    throw new Error("Tenant sandbox account not configured");
  }
}
export async function verifyTenantSandboxIdentity(token: string, account: Account) {
  assertAccount(account);
  return checkTenantSandboxToken(token, account.project_id);
}
function path(collection: string, id?: string) {
  if (!allowed.has(collection) || (id !== undefined && !idPattern.test(id))) throw new Error("Invalid tenant sandbox collection or document");
  return collection + (id === undefined ? "" : "/" + id);
}
function root(account: Account) {
  assertAccount(account);
  return `projects/${account.project_id}/databases/(default)/documents`;
}
function encode(fields: Record<string, FieldValue>) {
  return Object.fromEntries(Object.entries(fields).map(([k,v]) => [k, v === null ? { nullValue:null } :
    typeof v === "string" ? { stringValue:v } : typeof v === "boolean" ? { booleanValue:v } :
    Number.isSafeInteger(v) ? { integerValue:String(v) } : { doubleValue:v }]));
}
type Wire = { name:string; updateTime?:string; fields?:Record<string, Record<string, unknown>> };
function decode(doc: Wire, expected: string, exact: boolean): FsDoc {
  if (typeof doc?.name !== "string" || (exact ? doc.name !== expected : !doc.name.startsWith(expected + "/"))) throw Error("Unexpected sandbox document");
  const id = exact ? doc.name.split("/").pop()! : doc.name.slice(expected.length + 1);
  if (!idPattern.test(id) || typeof doc.updateTime !== "string" || !doc.updateTime) throw Error("Invalid sandbox document");
  const fields = Object.fromEntries(Object.entries(doc.fields ?? {}).map(([k,v]) => [k,
    typeof v.stringValue === "string" ? v.stringValue :
    typeof v.booleanValue === "boolean" ? v.booleanValue :
    typeof v.integerValue === "string" ? Number(v.integerValue) :
    typeof v.doubleValue === "number" ? v.doubleValue : null]));
  return { id, updateTime:doc.updateTime, fields };
}
async function api(account: Account) {
  const base = root(account);
  const token = await serviceAccessToken(account);
  return { base, call: (suffix:string, init:RequestInit={}) => {
    assertAccount(account);
    return fetch("https://firestore.googleapis.com/v1/" + base + suffix, {
      ...init, headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    });
  }};
}
function checkedLimit(limit:number) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 101) throw Error("Invalid sandbox query limit");
  return limit;
}
async function query(client:Awaited<ReturnType<typeof api>>, collection:string, limit:number, field?:string,value?:string,transaction?:string) {
  path(collection);
  if (field !== undefined && !(["tenantId","driverScope"].includes(field) || (collection === "hdTenantMembersV1" && field === "uid"))) throw Error("Invalid sandbox query field");
  const res=await client.call(":runQuery",{method:"POST",body:JSON.stringify({
    ...(transaction ? {transaction}:{}), structuredQuery:{from:[{collectionId:collection}],limit:checkedLimit(limit),
    ...(field === undefined?{}:{where:{fieldFilter:{field:{fieldPath:field},op:"EQUAL",value:{stringValue:value}}}})}
  })});
  if (!res.ok) throw Error("Tenant sandbox query failed");
  const rows=await res.json() as Array<{document?:Wire}>;
  return rows.filter(row=>row.document).map(row=>decode(row.document!,client.base+"/"+collection,false));
}
export async function listSandboxDocs(account:Account,collection:string,limit:number) {
  return query(await api(account),collection,limit);
}
type Write = {update:{name:string;fields:ReturnType<typeof encode>};updateMask?:{fieldPaths:string[]};currentDocument:{exists?:boolean;updateTime?:string}};
export async function withSandboxTx<T>(account:Account, run:(tx:Tx)=>Promise<T>):Promise<T> {
  const client=await api(account);
  for(let attempt=0;attempt<5;attempt++) {
    const begin=await client.call(":beginTransaction",{method:"POST",body:JSON.stringify({options:{readWrite:{}}})});
    if(!begin.ok) throw Error("Tenant sandbox transaction unavailable");
    const {transaction}=await begin.json() as {transaction:string};
    if(typeof transaction!=="string" || !transaction) throw Error("Invalid sandbox transaction");
    const writes:Write[]=[];
    const rollback=()=>client.call(":rollback",{method:"POST",body:JSON.stringify({transaction})}).catch(()=>undefined);
    const tx:Tx={
      get:async (c,id)=>{
        const p=path(c,id), res=await client.call("/"+p+"?transaction="+encodeURIComponent(transaction));
        if(res.status===404) return null;
        if(!res.ok) throw Error("Tenant sandbox read failed");
        return decode(await res.json() as Wire,client.base+"/"+p,true);
      },
      queryEqual:(c,field,value,limit=100)=>query(client,c,limit,field,value,transaction),
      patch:(c,id,fields,updateTime)=>{
        if(!updateTime) throw Error("Sandbox update requires revision");
        writes.push({update:{name:client.base+"/"+path(c,id),fields:encode(fields)},updateMask:{fieldPaths:Object.keys(fields)},currentDocument:{updateTime}});
      },
      create:(c,id,fields)=>writes.push({update:{name:client.base+"/"+path(c,id),fields:encode(fields)},currentDocument:{exists:false}}),
    };
    try {
      const result=await run(tx);
      if(!writes.length) { await rollback(); return result; }
      const res=await client.call(":commit",{method:"POST",body:JSON.stringify({transaction,writes})});
      if(res.ok) return result;
      const err=await res.json().catch(()=>null) as {error?:{status?:string}}|null;
      await rollback();
      if(res.status===409 || err?.error?.status==="ABORTED" || err?.error?.status==="FAILED_PRECONDITION") continue;
      throw Error("Tenant sandbox commit failed");
    } catch(error) { await rollback(); throw error; }
  }
  throw Error("Tenant sandbox transaction retry limit");
}
