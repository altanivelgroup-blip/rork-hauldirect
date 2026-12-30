import {registerHooks} from "node:module";
import {pathToFileURL} from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
const src=path.resolve(new URL("../src",import.meta.url).pathname);
const fixture=new Map([
  ["fleetLoads/load1",{status:"in_transit",driverId:"driver1",reference:"HD-1",originCity:"Las Vegas",originState:"NV",originStreet:"10 Main St",destCity:"Phoenix",destState:"AZ"}],
  ["fleetLoads/load2",{status:"in_transit",driverId:"driver2",reference:"HD-2"}],
  ["fleetLoads/self",{status:"en_route",driverId:"owner",reference:"HD-self"}],
  ["transportRequests/request1",{status:"confirmed",jobStatus:"picked_up",assignmentKind:"driver",assignedDriverId:"driver1",reference:"HD-R",pickupPlace:"Las Vegas, NV",deliveryPlace:"Phoenix, AZ"}],
  ["transportRequests/pending",{status:"pending",assignmentKind:"driver",assignedDriverId:"driver1",reference:"hidden"}]
]);
const owner={role:"owner",email:"owner@example.test"},alice={role:"driver",email:"alice@example.test",driver:{id:"driver1",name:"Alice"}},bob={role:"driver",email:"bob@example.test",driver:{id:"driver2",name:"Bob"}};
const getDoc=(key)=>fixture.has(key)?{id:key.split("/")[1],fields:{...fixture.get(key)},updateTime:"fixture"}:null;
const list=(c)=>[...fixture.keys()].filter(k=>k.startsWith(c+"/")).map(getDoc);
globalThis.hdTrackingFixture={fixture,getDoc,list,auth:owner,reads:0};
const stubs={
  "@/server/fleet":'export async function authorizeFleet(){const f=globalThis.hdTrackingFixture;return f.auth?{ok:true,account:{},user:f.auth}:{ok:false,response:Response.json({}, {status:401})}}',
  "@/server/api-input":"export const readJson=r=>r.json()",
  "@/server/operator-auth":'export const noStoreJson=(body,status=200)=>Response.json(body,{status,headers:{"cache-control":"no-store"}})',
  "@/server/dispatch":'export class DispatchError extends Error {constructor(message,code,status=409){super(message);this.code=code;this.status=status}} export const dispatchResponse=e=>Response.json({error:e.message,code:e.code},{status:e.status??500})',
  "@tanstack/react-router":"export const createFileRoute=()=>opts=>opts",
  "@/server/store":`const f=globalThis.hdTrackingFixture;
export const flag=(d,k)=>d?.fields[k]===true;
export const str=(d,k)=>typeof d?.fields[k]==="string"?d.fields[k]:"";
export async function fsGet(_,c,id){f.reads++;return f.getDoc(c+'/'+id)}
export async function fsList(_,c){f.reads++;return f.list(c)}
export async function fsQueryEqual(_,c,k,v){f.reads++;return f.list(c).filter(d=>d.fields[k]===v)}
export async function withTx(_,run){let staged=[];const result=await run({get:async(c,id)=>f.getDoc(c+'/'+id),create:(c,id,fields)=>staged.push(()=>{if(f.fixture.has(c+'/'+id))throw Error("Duplicate");f.fixture.set(c+'/'+id,fields)}),patch:(c,id,fields)=>staged.push(()=>f.fixture.set(c+'/'+id,{...f.fixture.get(c+'/'+id),...fields}))});staged.forEach(fn=>fn());return result;}`
};
registerHooks({resolve(spec,context,next){if(stubs[spec])return{url:"data:text/javascript,"+encodeURIComponent(stubs[spec]),shortCircuit:true};
 if(spec.startsWith("@/"))return{url:pathToFileURL(path.join(src,spec.slice(2)+".ts")).href,shortCircuit:true};
 if(spec.startsWith("./")&&!path.extname(spec)&&context.parentURL?.startsWith("file:"))return{url:new URL(spec+".ts",context.parentURL).href,shortCircuit:true};
 return next(spec,context);}});
const {Route:tracking}=await import(pathToFileURL(path.join(src,"routes/api/fleet/tracking.ts")));
const {Route:messages}=await import(pathToFileURL(path.join(src,"routes/api/fleet/messages.ts")));
const {roadProgress,readPlannedStop}=await import(pathToFileURL(path.join(src,"lib/tracking/stadiaLiveRoad.ts")));
const {gpsMotion}=await import(pathToFileURL(path.join(src,"lib/tracking/hqLiveGps.ts")));
const {statusOf}=await import(pathToFileURL(path.join(src,"lib/tracking/model.ts")));
const req=(route,body,params="")=>{const method=body?"POST":"GET";return route.server.handlers[method]({request:new Request("https://local.test/api/test"+params,body?{method,headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{method})})};
let checks=0;
function equal(a,b){assert.deepEqual(a,b);checks++}
async function json(route,body,params){const r=await req(route,body,params);equal(r.status,200);return r.json()}
const setUser=u=>{globalThis.hdTrackingFixture.auth=u};
const orig=JSON.stringify([...fixture]);
setUser(null);equal((await req(tracking)).status,401);equal((await req(messages)).status,401);equal(globalThis.hdTrackingFixture.reads,0);
setUser(owner);let board=await json(tracking);equal(board.rows.length,4);equal(board.rows.find(r=>r.id==="self").canShare,true);equal(board.rows.find(r=>r.id==="load1").canShare,false);
setUser(alice);board=await json(tracking);equal(board.rows.map(r=>r.id).sort(),["load1","request1"]);equal(board.rows[0].canShare,true);equal(board.rows[0].sharing,false);
const session=crypto.randomUUID(),target={source:"fleet",id:"load1",session};
equal((await req(tracking,{...target,action:"start",id:"load2"})).status,403);
equal((await req(tracking,{...target,action:"location",lat:36,lng:-115,timestampMs:Date.now()})).status,409);
await json(tracking,{...target,action:"start"});
equal((await req(tracking,{...target,action:"location",lat:100,lng:-115,timestampMs:Date.now()})).status,422);
equal((await req(tracking,{...target,action:"location",lat:36,lng:-115,timestampMs:Date.now()-300000})).status,422);
const fix={lat:36,lng:-115,timestampMs:Date.now(),speedMph:55};
await json(tracking,{...target,action:"location",...fix});board=await json(tracking);equal(board.rows[0].fix.lat,36);equal(statusOf(board.rows[0]),"moving");equal(gpsMotion(board.rows[0].fix,Date.now()+130000),"stale");
setUser(owner);board=await json(tracking);equal(board.rows.find(r=>r.id==="load1").fix.lng,-115);
setUser(bob);board=await json(tracking);equal(board.rows.map(r=>r.id),["load2"]);equal((await req(tracking,{...target,action:"stop"})).status,403);
setUser(alice);await json(tracking,{...target,action:"stop"});equal((await req(tracking,{...target,action:"location",...fix,timestampMs:Date.now()+1})).status,409);board=await json(tracking);equal(board.rows[0].fix,undefined);
equal(roadProgress([[36,-115],[36,-114]], [36,-114.5]),50);equal(roadProgress([[36,-115],[36,-114]], [35,-114.5]),undefined);equal(readPlannedStop({pickupLocation:"Las Vegas, NV"},"pickup").city,"Las Vegas");
setUser(owner);const dest={source:"fleet",id:"load1"};const msg={...dest,action:"send",body:"Pickup ETA?",nonce:crypto.randomUUID()};
await json(messages,msg);await json(messages,msg);equal(list("messages").length,1);
setUser(alice);let inbox=await json(messages);equal(inbox.conversations.find(r=>r.id==="load1").unread,true);let thread=await json(messages,undefined,"?source=fleet&id=load1");equal(thread.messages[0].body,"Pickup ETA?");await json(messages,{...dest,action:"read",seenAt:thread.messages[0].at});inbox=await json(messages);equal(inbox.conversations.find(r=>r.id==="load1").unread,false);
await json(messages,{...dest,action:"send",body:"On my way",nonce:crypto.randomUUID()});
setUser(bob);equal((await req(messages,undefined,"?source=fleet&id=load1")).status,403);equal((await req(messages,msg)).status,403);
setUser(owner);thread=await json(messages,undefined,"?source=fleet&id=load1");equal(thread.messages.map(m=>m.body).sort(),["On my way","Pickup ETA?"]);equal(thread.messages.find(m=>m.sender==="owner").read,true);
const preserved=JSON.stringify([...fixture].filter(([key])=>key.startsWith("fleetLoads/")||key.startsWith("transportRequests/")));equal(preserved,orig);
fixture.get("fleetLoads/load1").driverId="driver2";
setUser(alice);equal((await req(messages,undefined,"?source=fleet&id=load1")).status,403);
setUser(bob);thread=await json(messages,undefined,"?source=fleet&id=load1");equal(thread.messages.length,0);
fixture.get("fleetLoads/load1").status="delivered";
equal((await req(messages,{...dest,action:"send",body:"Closed",nonce:crypto.randomUUID()})).status,409);
equal((await req(tracking,{...target,action:"start"})).status,403);
console.log(checks+" tracking and messaging assertions passed with simulated Firestore and actual route handlers.");
