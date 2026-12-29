import { FIREBASE_PROJECT_ID } from "./transport-request";
import {PHASE5_GPS_TTL_MS,type Phase5Assignment,type Phase5Message,type Phase5Fix,type Phase5Thread} from "./driver-phase5";
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const text=(v:unknown,max:number):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=max;
const number=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
const bad=():never=>{throw new Error("Invalid test channel response");};
const statuses=["booked","en_route","in_transit","delivered"];
function envelope(v:unknown){
  if(!record(v)||v.ok!==true||v.version!==1||v.mode!=="phase5_comms_pilot"||v.projectId!==FIREBASE_PROJECT_ID||v.role!=="dispatch")return bad();
  return v;
}
function assignment(v:unknown):Phase5Assignment {
  if(!record(v)||!id(v.id)||!id(v.driverId)||v.driverId==="owner"||!text(v.driverName,120)||!v.driverName.startsWith("TEST")||!text(v.reference,120)||!statuses.includes(String(v.status)))return bad();
  return {id:v.id,driverId:v.driverId,reference:v.reference,driverName:v.driverName,status:v.status as Phase5Assignment["status"]};
}
export function decodeDispatcherList(raw:unknown):Phase5Assignment[]{
  const data=envelope(raw);if(!Array.isArray(data.assignments)||data.assignments.length>20)return bad();
  const list=data.assignments.map(assignment);if(new Set(list.map(x=>x.id)).size!==list.length)return bad();return list;
}
export type DispatchView = {thread:Phase5Thread;expiresAt:number|null};
export function decodeDispatcherThread(raw:unknown,expected:Pick<Phase5Assignment,"id"|"driverId">,started:number,finished:number):DispatchView{
  const data=envelope(raw),a=assignment(data.assignment);
  if(a.id!==expected.id||a.driverId!==expected.driverId||!number(data.observedAt,1,Number.MAX_SAFE_INTEGER)||!Array.isArray(data.messages)||data.messages.length>100)return bad();
  const observedAt=data.observedAt,seen=new Set<string>();
  const messages=data.messages.map((m):Phase5Message=>{
    if(!record(m)||!id(m.id)||seen.has(m.id)||(m.sender!=="dispatch"&&m.sender!=="driver")||!text(m.text,1000)||typeof m.at!=="string"||!Number.isFinite(Date.parse(m.at)))return bad();
    seen.add(m.id);return {id:m.id,sender:m.sender,text:m.text,at:m.at};
  });
  const g=data.gps;
  if(!record(g)||g.lease!==null||(g.state!=="live"&&g.state!=="off"&&g.state!=="locked"&&g.state!=="stale"))return bad();
  const moving=a.status==="en_route"||a.status==="in_transit";
  if(!moving&&g.state!=="locked"||moving&&g.state==="locked")return bad();
  let state:Phase5Thread["gps"]["state"]=g.state,fix:Phase5Fix|null=null,expiresAt:number|null=null;
  if(state==="live"){
    const p=g.fix;
    if(!record(p)||!number(p.latitude,-90,90)||!number(p.longitude,-180,180)||!number(p.accuracy,0,2000)||!number(p.capturedAt,1,Number.MAX_SAFE_INTEGER)||!number(p.receivedAt,1,observedAt))return bad();
    // Eliminate dependence on the dispatcher wall clock. Subtract the whole
    // round-trip duration conservatively before arming a local monotonic expiry.
    const remaining=PHASE5_GPS_TTL_MS-(observedAt-p.receivedAt)-Math.max(0,finished-started);
    if(remaining<=0)state="stale";
    else{fix={latitude:p.latitude,longitude:p.longitude,accuracy:p.accuracy,capturedAt:p.capturedAt,receivedAt:p.receivedAt};expiresAt=finished+remaining;}
  }else if(g.fix!==null)return bad();
  return {thread:{ok:true,version:1,mode:"phase5_comms_pilot",projectId:FIREBASE_PROJECT_ID,role:"dispatch",observedAt,assignment:a,messages,gps:{state,fix,lease:null}},expiresAt};
}
export function dispatchGps(view:DispatchView|null,monotonicNow:number){
  if(!view)return null;
  return view.expiresAt!==null&&monotonicNow>=view.expiresAt?{state:"stale" as const,fix:null,lease:null}:view.thread.gps;
}

// Shared operation gate: no older poll or send can apply or clear a newer one.
export type DispatchOperation={controller:AbortController;timer:ReturnType<typeof setTimeout>;kind:"poll"|"send"};
export class DispatchOperationGate{
  private op:DispatchOperation|null=null;
  get current(){return this.op;}
  begin(kind:DispatchOperation["kind"],timeout=12000){
    this.cancel();
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
    const op={controller,timer,kind};this.op=op;return op;
  }
  cancel(){const op=this.op;this.op=null;if(op){clearTimeout(op.timer);op.controller.abort();}}
  accepts(op:DispatchOperation){return this.op===op&&!op.controller.signal.aborted;}
  finish(op:DispatchOperation){clearTimeout(op.timer);if(this.op!==op)return false;this.op=null;return true;}
}
