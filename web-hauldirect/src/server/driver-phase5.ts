import { createHash, randomUUID } from "node:crypto";
import { phase4Settings } from "./driver-phase4";
import { phase3Assignment,phase3DriverProfile } from "./driver-phase3";
import { FIREBASE_PROJECT_ID } from "@/lib/transport-request";
import { checkFirebaseIdToken,operatorEmails,serviceAccount } from "./firebase";
import { noStoreJson } from "./operator-auth";
import { withTx,type Tx,type FsDoc } from "./store";
import { PHASE5_GPS_TTL_MS,type Phase5Assignment,type Phase5Fix,type Phase5Message,type Phase5Thread } from "@/lib/driver-phase5";

const COLLECTION="fleetPhase5Pilot";
const validId=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const norm=(v:unknown)=>typeof v==="string"?v.trim().toLowerCase():"";
const numeric=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
const only=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
const roles=["driver","dispatch"] as const;
type Role=typeof roles[number];
class PilotError extends Error {constructor(readonly status:number,readonly code:string){super(code);}}
type Settings=NonNullable<ReturnType<typeof phase4Settings>>&{ownerUid:string;ownerEmail:string};
type Account=NonNullable<ReturnType<typeof serviceAccount>>;
type Actor={role:Role;uid:string;email:string;settings:Settings;account:Account};
type State={messages:Phase5Message[];lease:string|null;fix:Phase5Fix|null};
const empty=():State=>({messages:[],lease:null,fix:null});
const liveStage=(a:Phase5Assignment)=>a.status==="en_route"||a.status==="in_transit";
function fail(status:number,code:string):never{throw new PilotError(status,code);}
export function phase5Settings(env:NodeJS.ProcessEnv):Settings|null{
  const prior=phase4Settings(env),ownerUid=env.HD_DRIVER_PHASE5_TEST_OPERATOR_UID,ownerEmail=norm(env.HD_DRIVER_PHASE5_TEST_OPERATOR_EMAIL);
  return env.HD_DRIVER_PHASE5_ENABLED==="1"&&prior&&validId(ownerUid)&&!prior.uids.has(ownerUid)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)?{...prior,ownerUid,ownerEmail}:null;
}
async function actor(request:Request,settings:Settings):Promise<Actor>{
  const token=/^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization")??"")?.[1];
  if(!token)return fail(401,"signed_out");
  const checked=await checkFirebaseIdToken(token);if(!checked.ok)return fail(401,"session_expired");
  const {uid,email}=checked.operator,address=norm(email),ops=operatorEmails();
  if(!ops.has(settings.ownerEmail))return fail(503,"pilot_not_connected");
  const dispatch=uid===settings.ownerUid&&address===settings.ownerEmail;
  if(!dispatch&&(!settings.uids.has(uid)||ops.has(address)))return fail(403,"not_pilot_user");
  const account=serviceAccount();if(!account||account.project_id!==FIREBASE_PROJECT_ID)return fail(503,"pilot_not_connected");
  return {role:dispatch?"dispatch":"driver",uid,email:address,settings,account};
}
async function assignment(tx:Tx,a:Actor,id:string){
  if(!a.settings.loadIds.includes(id))return fail(404,"not_assigned");
  const load=await tx.get("fleetLoads",id);
  if(!load||load.id!==id||!load.updateTime||norm(load.fields.createdBy)!==a.settings.ownerEmail||!validId(load.fields.driverId))return fail(404,"not_assigned");
  // Both parties re-check the same unique UID/email-bound active test profile.
  const profile=await tx.get("drivers",load.fields.driverId);
  const uid=profile?.fields.firebaseUid,email=norm(profile?.fields.email);
  if(!validId(uid)||!a.settings.uids.has(uid)||(a.role==="driver"&&(uid!==a.uid||email!==a.email)))return fail(404,"not_assigned");
  const driver=phase3DriverProfile(await tx.queryEqual("drivers","firebaseUid",uid,2),uid,email);
  if(!driver||driver.id!==load.fields.driverId||driver.id!==profile?.id||driver.email!==email||operatorEmails().has(driver.email))return fail(404,"not_assigned");
  const projected=phase3Assignment(load,driver,new Set([a.settings.ownerEmail]),a.settings.loadIds);
  if(!projected)return fail(404,"not_assigned");
  const result:Phase5Assignment={id,driverId:driver.id,driverName:driver.name,reference:projected.reference,status:projected.status};
  const key=createHash("sha256").update(JSON.stringify([id,driver.id,driver.uid,a.settings.ownerUid])).digest("hex");
  return {result,key};
}
function fixValid(v:unknown):v is Phase5Fix{
  return obj(v)&&only(v,["latitude","longitude","accuracy","capturedAt","receivedAt"])&&numeric(v.latitude,-90,90)&&numeric(v.longitude,-180,180)&&numeric(v.accuracy,0,2000)&&numeric(v.capturedAt,1,Number.MAX_SAFE_INTEGER)&&numeric(v.receivedAt,1,Number.MAX_SAFE_INTEGER);
}
function state(doc:FsDoc|null):State{
  if(!doc)return empty();
  try{
    if(!doc.updateTime||doc.fields.testRun!=="dispatch-preview"||typeof doc.fields.payload!=="string")throw Error();
    const s:unknown=JSON.parse(doc.fields.payload);
    if(!obj(s)||!only(s,["messages","lease","fix"])||!Array.isArray(s.messages)||s.messages.length>100||!(s.lease===null||validId(s.lease))||!(s.fix===null||fixValid(s.fix))||Boolean(s.lease)!==Boolean(s.fix))throw Error();
    const seen=new Set<string>();
    for(const m of s.messages){
      if(!obj(m)||!only(m,["id","sender","text","at"])||!validId(m.id)||seen.has(m.id)||(m.sender!=="driver"&&m.sender!=="dispatch")||typeof m.text!=="string"||!m.text.trim()||m.text.length>1000||typeof m.at!=="string"||!Number.isFinite(Date.parse(m.at)))throw Error();
      seen.add(m.id);
    }
    return s as State;
  }catch{return fail(409,"pilot_state_held");}
}
const base=(a:Actor)=>({ok:true as const,version:1 as const,mode:"phase5_comms_pilot" as const,projectId:FIREBASE_PROJECT_ID,role:a.role});
function thread(a:Actor,item:Phase5Assignment,s:State,now:number):Phase5Thread{
  const status=!liveStage(item)?"locked":!s.fix?"off":(now<s.fix.receivedAt||now-s.fix.receivedAt>=PHASE5_GPS_TTL_MS)?"stale":"live";
  return {...base(a),observedAt:now,assignment:item,messages:s.messages,gps:{state:status,fix:status==="live"?s.fix:null,lease:status==="live"&&a.role==="driver"?s.lease:null}};
}
async function input(request:Request){
  if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return fail(422,"invalid_request");
  const reader=request.body?.getReader();if(!reader)return fail(422,"invalid_request");
  let size=0;const chunks:Uint8Array[]=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8000){await reader.cancel();return fail(413,"invalid_request");}chunks.push(value);}}
  finally{reader.releaseLock();}
  try{const joined=new Uint8Array(size);let offset=0;for(const c of chunks){joined.set(c,offset);offset+=c.length;}const v:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(joined));if(!obj(v))throw Error();return v;}
  catch{return fail(422,"invalid_request");}
}
function update(a:Actor,item:Phase5Assignment,s:State,body:Record<string,unknown>,now:number):boolean{
  if(body.driverId!==item.driverId)return fail(409,"assignment_changed");
  if(body.action==="message"){
    if(!only(body,["action","id","driverId","messageId","text"])||!validId(body.messageId)||typeof body.text!=="string"||!body.text.trim()||body.text.trim().length>1000)return fail(422,"invalid_request");
    const text=body.text.trim(),existing=s.messages.find(m=>m.id===body.messageId);
    if(existing){if(existing.sender!==a.role||existing.text!==text)return fail(409,"duplicate");return false;}
    if(s.messages.length>=100)return fail(409,"pilot_thread_full");
    s.messages.push({id:body.messageId,sender:a.role,text,at:new Date(now).toISOString()});return true;
  }
  if(a.role!=="driver")return fail(403,"driver_only");
  if(body.action==="stop"){
    if(!only(body,["action","id","driverId","lease"])||!validId(body.lease))return fail(422,"invalid_request");
    if(s.lease!==body.lease)return fail(409,"gps_lease_expired");
    s.fix=null;s.lease=null;return true;
  }
  if(body.action!=="start"&&body.action!=="position")return fail(422,"invalid_request");
  if(!liveStage(item))return fail(409,"gps_locked");
  const start=body.action==="start";
  if(!only(body,["action","id","driverId","latitude","longitude","accuracy","capturedAt",...(start?[]:["lease"])])||
    !numeric(body.latitude,-90,90)||!numeric(body.longitude,-180,180)||!numeric(body.accuracy,0,2000)||
    !numeric(body.capturedAt,now-60_000,now+5_000))return fail(422,"invalid_fix");
  if(!start&&(!validId(body.lease)||body.lease!==s.lease||!s.fix||now-s.fix.receivedAt>=PHASE5_GPS_TTL_MS))return fail(409,"gps_lease_expired");
  if(s.fix&&now-s.fix.receivedAt<10_000)return fail(429,"gps_rate_limited");
  if(!start&&s.fix&&body.capturedAt<=s.fix.capturedAt)return fail(409,"stale_fix");
  s.lease=start?randomUUID():s.lease;
  s.fix={latitude:body.latitude,longitude:body.longitude,accuracy:body.accuracy,capturedAt:body.capturedAt,receivedAt:now};
  return true;
}

export async function handleDriverPhase5(request:Request,env:NodeJS.ProcessEnv=process.env):Promise<Response>{
  if(request.method!=="GET"&&request.method!=="POST")return noStoreJson({ok:false,code:"method_not_allowed"},405);
  const settings=phase5Settings(env);if(!settings)return noStoreJson({ok:false,code:"pilot_disabled"},404);
  try{
    const a=await actor(request,settings),url=new URL(request.url);
    const body=request.method==="POST"?await input(request):null;
    if(body&&url.search||!body&&url.search&&([...url.searchParams.keys()].length!==1||!url.searchParams.has("id")))return fail(422,"invalid_request");
    const id=body?body.id:url.searchParams.get("id");
    if(!body&&!url.search){
      // Explicit allowlist only. A non-assigned fixture is omitted, never disclosed.
      const assignments=await withTx(a.account,async tx=>{
        const result:Phase5Assignment[]=[];
        for(const id of settings.loadIds){try{result.push((await assignment(tx,a,id)).result);}catch(err){if(!(err instanceof PilotError&&err.status===404))throw err;}}
        return result;
      });
      return noStoreJson({...base(a),assignments});
    }
    if(!validId(id))return fail(422,"invalid_request");
    const result=await withTx(a.account,async tx=>{
      const {result:item,key}=await assignment(tx,a,id),doc=await tx.get(COLLECTION,key),s=state(doc),now=Date.now();
      if(body&&update(a,item,s,body,now)){
        const payload={payload:JSON.stringify(s),testRun:"dispatch-preview"};
        if(doc)tx.patch(COLLECTION,key,payload,doc.updateTime);else tx.create(COLLECTION,key,payload);
      }
      return thread(a,item,s,now);
    });
    return noStoreJson(result);
  }catch(err){return err instanceof PilotError?noStoreJson({ok:false,code:err.code},err.status):noStoreJson({ok:false,code:"pilot_unavailable"},503);}
}
