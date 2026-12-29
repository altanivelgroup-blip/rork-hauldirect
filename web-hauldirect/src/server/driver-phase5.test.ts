import { beforeEach,describe,expect,it,vi } from "vitest";
import { handleDriverPhase5,phase5Settings } from "./driver-phase5";
import { checkFirebaseIdToken,operatorEmails,serviceAccount } from "./firebase";
import { withTx,type Tx,type FsDoc,type FieldValue } from "./store";
vi.mock("./firebase",()=>({checkFirebaseIdToken:vi.fn(),operatorEmails:vi.fn(),serviceAccount:vi.fn()}));
vi.mock("./store",async original=>({...await original<typeof import("./store")>(),withTx:vi.fn()}));
const env={VERCEL_ENV:"preview",HD_DRIVER_PHASE3_ENABLED:"1",HD_DRIVER_PHASE4_ENABLED:"1",HD_DRIVER_PHASE5_ENABLED:"1",HD_DRIVER_PHASE3_TEST_UIDS:"uid-a,uid-b",HD_DRIVER_PHASE3_TEST_LOAD_IDS:"load-a,load-b",HD_DRIVER_PHASE5_TEST_OPERATOR_UID:"owner-uid",HD_DRIVER_PHASE5_TEST_OPERATOR_EMAIL:"owner@example.invalid"};
const owner=env.HD_DRIVER_PHASE5_TEST_OPERATOR_EMAIL;
const account={project_id:"hauldirect-16e5a",client_email:"fixture@example.invalid",private_key:"not-a-key"};
const doc=(id:string,fields:Record<string,FieldValue>,updateTime="rev-1"):FsDoc=>({id,fields,updateTime});
const driver=(id:string,uid:string,email:string)=>doc(id,{name:"TEST "+id,firebaseUid:uid,email,emailLower:email,active:true,testRun:"dispatch-preview"});
const load=(id:string,driverId:string)=>doc(id,{reference:"HD-TEST",driverId,createdBy:owner,testRun:"dispatch-preview",status:"en_route",originCity:"Test pickup",destCity:"Test delivery",signoffsJson:"{}",contactEmail:"SECRET",rateCents:9999});
let loads:Map<string,FsDoc>,drivers:Map<string,FsDoc>,states:Map<string,FsDoc>,writes:string[];
const driverEmail="driver-a@example.invalid",otherEmail="driver-b@example.invalid";
const clone=<T>(v:T):T=>structuredClone(v);
beforeEach(()=>{
  vi.resetAllMocks();loads=new Map([["load-a",load("load-a","driver-a")],["load-b",load("load-b","driver-b")]]);
  drivers=new Map([["driver-a",driver("driver-a","uid-a",driverEmail)],["driver-b",driver("driver-b","uid-b",otherEmail)]]);
  states=new Map();writes=[];
  vi.mocked(operatorEmails).mockReturnValue(new Set([owner,"other-owner@example.invalid"]));vi.mocked(serviceAccount).mockReturnValue(account);
  vi.mocked(checkFirebaseIdToken).mockImplementation(async token=>{
    if(token==="driver")return {ok:true,operator:{uid:"uid-a",email:driverEmail}};
    if(token==="other")return {ok:true,operator:{uid:"uid-b",email:otherEmail}};
    if(token==="owner")return {ok:true,operator:{uid:"owner-uid",email:owner}};
    if(token==="wrongowner")return {ok:true,operator:{uid:"not-owner-uid",email:owner}};
    if(token==="anotherowner")return {ok:true,operator:{uid:"owner-uid",email:"other-owner@example.invalid"}};
    return {ok:false,reason:"invalid"} as never;
  });
  vi.mocked(withTx).mockImplementation(async(_account,fn)=>{
    const staged:Array<()=>void>=[];
    const tx:Tx={get:async(c,id)=>clone((c==="fleetLoads"?loads:c==="drivers"?drivers:c==="fleetPhase5Pilot"?states:new Map()).get(id)??null),
      queryEqual:async(c,f,value)=>clone(c==="drivers"?[...drivers.values()].filter(d=>d.fields[f]===value):[]),
      create:(c,id,fields)=>staged.push(()=>{expect(c).toBe("fleetPhase5Pilot");expect(states.has(id)).toBe(false);states.set(id,doc(id,clone(fields)));writes.push(c);}),
      patch:(c,id,fields,rev)=>staged.push(()=>{expect(c).toBe("fleetPhase5Pilot");expect(states.get(id)?.updateTime).toBe(rev);Object.assign(states.get(id)!.fields,clone(fields));writes.push(c);})};
    const result=await fn(tx);staged.forEach(w=>w());return result;
  });
});
const url="https://test.invalid/api/driver/phase5";
const get=(token="driver",id?:string)=>new Request(url+(id!==undefined?"?id="+encodeURIComponent(id):""),{headers:{authorization:"Bearer "+token}});
const post=(body:unknown,token="driver")=>new Request(url,{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(body)});
const message=(text="Hello",messageId="msg-a",id="load-a",driverId="driver-a")=>({action:"message",id,driverId,messageId,text});
const fix=(action="start",lease?:string)=>({action,id:"load-a",driverId:"driver-a",latitude:36.12,longitude:-115.14,accuracy:20,capturedAt:Date.now(),...(lease?{lease}:{})});
async function call(r:Request,settings=env){const res=await handleDriverPhase5(r,settings);return {status:res.status,body:await res.json(),cache:res.headers.get("cache-control")};}
describe("Phase 5 pilot boundaries",()=>{
  for(const settings of [{VERCEL_ENV:"production"},{VERCEL_ENV:"development"},{HD_DRIVER_PHASE5_ENABLED:""},{HD_DRIVER_PHASE4_ENABLED:""},{HD_DRIVER_PHASE3_ENABLED:""},{HD_DRIVER_PHASE5_TEST_OPERATOR_UID:"uid-a"},{HD_DRIVER_PHASE5_TEST_OPERATOR_EMAIL:""}]){
    it("disabled before auth "+JSON.stringify(settings),async()=>{const e={...env,...settings};expect(phase5Settings(e)).toBeNull();expect((await call(get(),e)).status).toBe(404);expect(checkFirebaseIdToken).not.toHaveBeenCalled();expect(withTx).not.toHaveBeenCalled();});
  }
  it("rejects unknown identity",async()=>expect((await call(get("unknown"))).status).toBe(401));
  it("rejects other operator or same email wrong UID",async()=>{for(const t of ["wrongowner","anotherowner"])expect((await call(get(t))).status).toBe(403);});
  it("rejects wrong Firebase project",async()=>{vi.mocked(serviceAccount).mockReturnValue({...account,project_id:"veloz-os"});expect((await call(get())).status).toBe(503);expect(withTx).not.toHaveBeenCalled();});
  it("lists only assigned fixture, owner sees both",async()=>{let a=await call(get());expect(a.status).toBe(200);expect(a.cache).toBe("no-store");expect(a.body.assignments.map((x:any)=>x.id)).toEqual(["load-a"]);expect(JSON.stringify(a.body)).not.toMatch(/SECRET|rateCents|uid-a|driver-a@example/);expect((await call(get("owner"))).body.assignments).toHaveLength(2);});
  it("forbids foreign load even when ID is allowlisted",async()=>{expect((await call(get("driver","load-b"))).status).toBe(404);expect((await call(post(message("x","msg-a","load-b","driver-b")))).status).toBe(404);expect(writes).toEqual([]);});
  it("rejects non-fixture, other owner, deactivated and ambiguous profiles",async()=>{
    loads.get("load-a")!.fields.testRun="live";expect((await call(get("driver","load-a"))).status).toBe(404);
    loads.get("load-a")!.fields.testRun="dispatch-preview";loads.get("load-a")!.fields.createdBy="other-owner@example.invalid";expect((await call(get("owner","load-a"))).status).toBe(404);
    loads.get("load-a")!.fields.createdBy=owner;drivers.get("driver-a")!.fields.active=false;expect((await call(get("owner","load-a"))).status).toBe(404);
    drivers.get("driver-a")!.fields.active=true;drivers.set("duplicate",driver("duplicate","uid-a",driverEmail));expect((await call(get("driver","load-a"))).status).toBe(404);
  });
  it("two-way sender attribution, same thread, idempotent retry, no load writes",async()=>{
    const before=clone(loads.get("load-a"));expect((await call(post(message("  Hello  ")))).body.messages[0]).toMatchObject({text:"Hello",sender:"driver"});
    expect((await call(post(message("Hello")))).body.messages).toHaveLength(1);
    expect((await call(post(message("Changed")))).status).toBe(409);
    expect((await call(post(message("Reply","msg-b"),"owner"))).body.messages.map((m:any)=>m.sender)).toEqual(["driver","dispatch"]);
    expect((await call(get("driver","load-a"))).body.messages.map((m:any)=>m.text)).toEqual(["Hello","Reply"]);
    expect(loads.get("load-a")).toEqual(before);expect(writes).toEqual(["fleetPhase5Pilot","fleetPhase5Pilot"]);
  });
  it("caller cannot forge sender, recipient, or oversized text",async()=>{for(const b of [{...message(),sender:"dispatch"},{...message(),driverId:"driver-b"},message(""),message("x".repeat(1001)),{...message(),junk:"x".repeat(8100)}])expect((await call(post(b))).status).toBeGreaterThanOrEqual(400);expect(writes).toEqual([]);});
  it("reassignment immediately hides old thread and denies driver's updates",async()=>{
    await call(post(message()));loads.get("load-a")!.fields.driverId="driver-b";
    expect((await call(get("driver","load-a"))).status).toBe(404);expect((await call(post(message("x","msg-c")))).status).toBe(404);
    expect((await call(get("owner","load-a"))).body.messages).toEqual([]);
  });
  it("holds corrupted state rather than resetting it",async()=>{await call(post(message()));[...states.values()][0]!.fields.payload="broken";expect((await call(post(message("x","msg-b")))).status).toBe(409);expect(writes).toHaveLength(1);});
});
describe("Phase 5 consent/lease GPS",()=>{
  it("fresh explicit start exposes recent fix to dispatch but not lease, driver-only writes",async()=>{
    expect((await call(get("owner","load-a"))).body.gps).toEqual({state:"off",fix:null,lease:null});expect((await call(post(fix(),"owner"))).status).toBe(403);
    const start=await call(post(fix()));expect(start.status).toBe(200);expect(start.body.gps.lease).toBeTruthy();
    const view=await call(get("owner","load-a"));expect(view.body.gps).toMatchObject({state:"live",fix:{latitude:36.12,longitude:-115.14,accuracy:20},lease:null});
    expect((await call(post(fix("position",start.body.gps.lease)))).status).toBe(429);
  });
  it("explicit stop hides coordinates and prevents old lease from coming back",async()=>{
    const start=await call(post(fix())),lease=start.body.gps.lease;expect((await call(post({action:"stop",id:"load-a",driverId:"driver-a",lease}))).body.gps).toEqual({state:"off",fix:null,lease:null});
    expect((await call(post(fix("position",lease)))).status).toBe(409);
    expect((await call(get("owner","load-a"))).body.gps.fix).toBeNull();
  });
  it("no tracking before movement or after delivery",async()=>{
    loads.get("load-a")!.fields.status="booked";expect((await call(post(fix()))).status).toBe(409);
    loads.get("load-a")!.fields.status="en_route";await call(post(fix()));loads.get("load-a")!.fields.status="delivered";
    expect((await call(get("owner","load-a"))).body.gps).toEqual({state:"locked",fix:null,lease:null});
    expect((await call(post(fix()))).status).toBe(409);
  });
  it("rejects stale, future, invalid or forged GPS payloads",async()=>{for(const b of [{...fix(),latitude:91},{...fix(),longitude:-181},{...fix(),accuracy:-1},{...fix(),accuracy:2001},{...fix(),capturedAt:Date.now()-61_000},{...fix(),capturedAt:Date.now()+6000},{...fix(),receivedAt:Date.now()},fix("position","forged")])expect((await call(post(b))).status).toBeGreaterThanOrEqual(400);expect(writes).toEqual([]);});
  it("expires unrenewed location, permits fresh consent, and blocks stale lease",async()=>{
    const start=await call(post(fix())),lease=start.body.gps.lease;
    const time=Date.now();const clock=vi.spyOn(Date,"now").mockReturnValue(time+100_000);
    try{expect((await call(get("owner","load-a"))).body.gps).toEqual({state:"stale",fix:null,lease:null});expect((await call(post(fix("position",lease)))).status).toBe(409);const fresh=await call(post(fix()));expect(fresh.body.gps.lease).not.toBe(lease);}
    finally{clock.mockRestore();}
  });
  it("renews current consent with newer GPS fix, not replayed older samples",async()=>{
    const start=await call(post(fix())),lease=start.body.gps.lease,time=Date.now();const clock=vi.spyOn(Date,"now").mockReturnValue(time+20_000);
    try{expect((await call(post({...fix("position",lease),capturedAt:time-1000}))).status).toBe(409);expect((await call(post({...fix("position",lease),latitude:36.25}))).body.gps.fix.latitude).toBe(36.25);}
    finally{clock.mockRestore();}
  });
});

// Run against the actual native HTTP transport with synthetic auth and storage.
const nativePath=process.env.HD_PHASE5_NATIVE_SOURCE_PATH;
describe.skipIf(!nativePath)("actual native Phase 5 client ↔ server handler",()=>{
  it("round trips driver/dispatcher messages, GPS start/renew/stop and authorization",async()=>{
    const n=await import(/* @vite-ignore */ nativePath!);
    const origin="https://phase5-fixture.example.invalid",client=n.createPhase5Client([origin]);
    const identity={uid:"uid-a",email:driverEmail,token:"driver",claims:{aud:n.HAULDIRECT_PROJECT_ID,iss:"https://securetoken.google.com/hauldirect-16e5a",sub:"uid-a",email:driverEmail}};
    const input={apiOrigin:origin,identity,driverId:"driver-a"};
    const requests:string[]=[];
    const request=async(url:string,init:RequestInit)=>{
      requests.push(url);
      if(url===origin+"/api/config"){expect(new Headers(init.headers).has("authorization")).toBe(false);return Response.json({mode:"live",firebase:{projectId:n.HAULDIRECT_PROJECT_ID,authDomain:n.HAULDIRECT_FIREBASE_CONFIG.authDomain}});}
      return handleDriverPhase5(new Request(url,init),env);
    };
    const list=await client.list(input,request);expect(list.map((a:any)=>a.id)).toEqual(["load-a"]);
    const a=list[0];expect((await client.mutate(input,a,{action:"message",messageId:"m-native",text:"Driver hello"},request)).messages[0].sender).toBe("driver");
    await call(post(message("Dispatch reply","m-owner"),"owner"));
    expect((await client.read(input,a,request)).messages.map((m:any)=>m.text)).toEqual(["Driver hello","Dispatch reply"]);
    const coords={latitude:36.12,longitude:-115.14,accuracy:20,capturedAt:Date.now()};
    const started=await client.mutate(input,a,{action:"start",...coords},request);expect(started.gps.lease).toBeTruthy();
    expect((await call(get("owner","load-a"))).body.gps.fix.latitude).toBe(coords.latitude);
    const now=Date.now(),clock=vi.spyOn(Date,"now").mockReturnValue(now+20_000);
    try{const renewed=await client.mutate(input,a,{action:"position",lease:started.gps.lease,...coords,latitude:36.22,capturedAt:Date.now()},request);expect(renewed.gps.fix.latitude).toBe(36.22);}
    finally{clock.mockRestore();}
    expect((await client.mutate(input,a,{action:"stop",lease:started.gps.lease},request)).gps.state).toBe("off");
    loads.get("load-a")!.fields.driverId="driver-b";await expect(client.read(input,a,request)).rejects.toMatchObject({code:"not_assigned"});
    expect(requests.every(u=>u===origin+"/api/config"||u.startsWith(origin+"/api/driver/phase5"))).toBe(true);
  });
});
