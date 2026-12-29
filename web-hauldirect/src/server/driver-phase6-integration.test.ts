// Whole journey across the actual HaulDirect operator domain functions and native
// HTTP client, using one synthetic memory store. No network, real credentials,
// Firebase writes, emails, payments or mobile build.
import { beforeEach,describe,expect,it,vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { handleDriverPhase3 } from "./driver-phase3";
import { handleDriverPhase4,strictSignoffs } from "./driver-phase4";
import { handleDriverPhase5 } from "./driver-phase5";
import { PHOTO,SIGNATURE } from "./driver-phase4-fixtures";
import { authorizeFleet,fleetAction,snapshot } from "./fleet";
import { checkFirebaseIdToken,operatorEmails,serviceAccount } from "./firebase";
import { fsGet,fsList,fsCreate,fsQueryEqual,getFile,putFileIfAbsent,withTx,type FsDoc,type Tx,type FieldValue } from "./store";

vi.mock("./firebase",async original=>({...await original<typeof import("./firebase")>(),checkFirebaseIdToken:vi.fn(),operatorEmails:vi.fn(),serviceAccount:vi.fn()}));
vi.mock("./store",async original=>({...await original<typeof import("./store")>(),fsGet:vi.fn(),fsList:vi.fn(),fsCreate:vi.fn(),fsQueryEqual:vi.fn(),getFile:vi.fn(),putFileIfAbsent:vi.fn(),withTx:vi.fn()}));
const owner="phase6-owner@example.invalid",aEmail="phase6-driver-a@example.invalid",bEmail="phase6-driver-b@example.invalid";
const account={project_id:"hauldirect-16e5a",client_email:"fixture@example.invalid",private_key:"not-a-key"};
const env={VERCEL_ENV:"preview",HD_DRIVER_PHASE3_ENABLED:"1",HD_DRIVER_PHASE4_ENABLED:"1",HD_DRIVER_PHASE5_ENABLED:"1",HD_DRIVER_PHASE3_TEST_UIDS:"uid-a,uid-b",HD_DRIVER_PHASE3_TEST_LOAD_IDS:"load-1,load-2",HD_DRIVER_PHASE5_TEST_OPERATOR_UID:"owner-uid",HD_DRIVER_PHASE5_TEST_OPERATOR_EMAIL:owner};
const clone=<T>(v:T):T=>structuredClone(v);
const doc=(id:string,fields:Record<string,FieldValue>,updateTime="rev-1"):FsDoc=>({id,fields,updateTime});
const driver=(id:string,uid:string,email:string)=>doc(id,{name:"TEST "+id,firebaseUid:uid,email,emailLower:email,active:true,testRun:"dispatch-preview"});
let db:Map<string,Map<string,FsDoc>>,objects:Map<string,{bytes:ArrayBuffer;contentType:string}>,writes:Array<{collection:string;id:string;keys:string[]}>,rev:number;
const map=(name:string)=>{const m=db.get(name);if(!m)throw new Error("Unexpected collection "+name);return m;};
const network=()=>{throw new Error("OFFLINE TEST: external network forbidden");};

beforeEach(()=>{
  vi.resetAllMocks();rev=1;writes=[];objects=new Map();
  db=new Map(["fleetLoads","fleetUnits","fleetProfile","fleetInvoices","fleetLeads","drivers","fleetPhase5Pilot"].map(n=>[n,new Map()]));
  map("drivers").set("driver-a",driver("driver-a","uid-a",aEmail));map("drivers").set("driver-b",driver("driver-b","uid-b",bEmail));
  vi.mocked(checkFirebaseIdToken).mockImplementation(async token=>{
    if(token==="owner")return {ok:true,operator:{uid:"owner-uid",email:owner}};
    if(token==="driver-a")return {ok:true,operator:{uid:"uid-a",email:aEmail}};
    if(token==="driver-b")return {ok:true,operator:{uid:"uid-b",email:bEmail}};
    return {ok:false,reason:"invalid"} as never;
  });
  vi.mocked(operatorEmails).mockReturnValue(new Set([owner]));vi.mocked(serviceAccount).mockReturnValue(account);
  vi.mocked(fsGet).mockImplementation(async(_a,c,id)=>clone(map(c).get(id)??null));
  vi.mocked(fsList).mockImplementation(async(_a,c,limit=200)=>clone([...map(c).values()].slice(0,limit)));
  vi.mocked(fsQueryEqual).mockImplementation(async(_a,c,f,v,limit=200)=>clone([...map(c).values()].filter(d=>d.fields[f]===v).slice(0,limit)));
  vi.mocked(fsCreate).mockImplementation(async(_a,c,fields)=>{
    if(c!=="fleetLoads"&&c!=="fleetUnits")throw Error("Unexpected create in "+c);
    const id=(c==="fleetLoads"?"load-":"unit-")+(map(c).size+1),d=doc(id,clone(fields),"rev-"+(++rev));map(c).set(id,d);writes.push({collection:c,id,keys:Object.keys(fields)});return clone(d);
  });
  vi.mocked(getFile).mockImplementation(async k=>objects.get(k)??null);
  vi.mocked(putFileIfAbsent).mockImplementation(async(k,b,t)=>{if(objects.has(k))throw Error("Immutable object collision");objects.set(k,{bytes:b,contentType:t});});
  vi.mocked(withTx).mockImplementation(async(_a,fn)=>{
    const staged:Array<{collection:string;id:string;fields:Record<string,FieldValue>;version?:string}>=[];
    const tx:Tx={get:async(c,id)=>clone(map(c).get(id)??null),queryEqual:async(c,f,v,limit=200)=>clone([...map(c).values()].filter(d=>d.fields[f]===v).slice(0,limit)),create:(c,id,fields)=>staged.push({collection:c,id,fields}),patch:(c,id,fields,version)=>staged.push({collection:c,id,fields,version})};
    const result=await fn(tx);
    for(const w of staged){const prev=map(w.collection).get(w.id);if(w.version?prev?.updateTime!==w.version:!!prev)throw Error("Synthetic precondition failure");}
    for(const w of staged){
      if(!["fleetLoads","fleetUnits","fleetPhase5Pilot"].includes(w.collection))throw Error("Unexpected protected write "+w.collection);
      const prev=map(w.collection).get(w.id);map(w.collection).set(w.id,doc(w.id,{...(prev?.fields??{}),...clone(w.fields)},"rev-"+(++rev)));writes.push({collection:w.collection,id:w.id,keys:Object.keys(w.fields)});
    }
    return result;
  });
});
const origin="https://synthetic-phase6.example.invalid";
async function ownerAction(body:Record<string,unknown>){
  const auth=await authorizeFleet(new Request(origin+"/api/fleet/",{headers:{authorization:"Bearer owner"}}));
  if(!auth.ok)throw Error("Synthetic owner auth failed");expect(auth.user.role).toBe("owner");
  await fleetAction(auth.account,auth.user,body,origin);return snapshot(auth.account,auth.user,origin);
}
async function ownerSnapshot(){const auth=await authorizeFleet(new Request(origin+"/api/fleet/",{headers:{authorization:"Bearer owner"}}));if(!auth.ok)throw Error();return snapshot(auth.account,auth.user,origin);}
function bytes(s:string){return new Uint8Array(Buffer.from(s,"base64")).buffer;}
async function fixture(kind:"auto"|"freight",driverId="driver-a"){
  const body={action:"createLoad",shipmentKind:kind,originStreet:"Synthetic pickup",originCity:"Test pickup",originState:"NV",destStreet:"Synthetic destination",destCity:"Test destination",destState:"CA",pickupDate:"2026-12-29",deliveryDate:"2026-12-30",equipment:"wedge3",rateCents:10000,loadedMiles:100,deadheadMiles:10,truckId:"unit-1",driverId,contactEmail:"synthetic-contact@example.invalid",autoSend:false,testRun:"dispatch-preview"};
  return ownerAction({...body,...(kind==="auto"?{vin:"1ABCDEFGHJKLMN234",year:"2024",make:"Synthetic",model:"Truck"}:{commodity:"Synthetic boxed freight",freightCategory:"general",freightWeightLbs:100})});
}
function ownerReq(id:string,body?:Record<string,unknown>){
  return new Request(origin+"/api/driver/phase5"+(body?"":"?id="+id),{method:body?"POST":"GET",headers:{authorization:"Bearer owner",...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify({id,...body})}:{})});
}
async function ownerChannel(id:string,body?:Record<string,unknown>){
  const r=await handleDriverPhase5(ownerReq(id,body),env);const v=await r.json();expect(r.status,JSON.stringify(v)).toBe(200);return v;
}
const source=process.env.HD_PHASE6_NATIVE_SOURCE_PATH;
describe.skipIf(!source)("Phase 6 full shared-fixture contract",()=>{
  async function clients(){
    const n=await import(/* @vite-ignore */ source!);
    // Use actual independently pinned production-excluding native origins, but
    // intercept every HTTP request in-process. The fixture URL never goes out.
    const pinned=n.APPROVED_PHASE5_PREVIEW_ORIGINS[0],phase3Origin=n.APPROVED_PHASE3_PREVIEW_ORIGINS[0];
    const requests:string[]=[];
    const request=async(url:string,init:RequestInit)=>{
      requests.push(url);const r=new Request(url,init),path=new URL(url).pathname;
      expect([pinned,phase3Origin]).toContain(new URL(url).origin);
      if(path==="/api/config"){expect(r.headers.has("authorization")).toBe(false);return Response.json({mode:"live",firebase:{projectId:"hauldirect-16e5a",authDomain:"hauldirect-16e5a.firebaseapp.com"}});}
      if(path==="/api/driver/phase3")return handleDriverPhase3(r,env);
      if(path==="/api/driver/phase4")return handleDriverPhase4(r,env);
      if(path==="/api/driver/phase5")return handleDriverPhase5(r,env);
      return network();
    };
    const make=(key:"a"|"b")=>{
      const email=key==="a"?aEmail:bEmail,uid="uid-"+key,identity={uid,email,token:"driver-"+key,claims:{aud:"hauldirect-16e5a",iss:"https://securetoken.google.com/hauldirect-16e5a",sub:uid,email}};
      const v4={apiOrigin:pinned,identity},v3={apiOrigin:phase3Origin,identity},v5={...v4,driverId:"driver-"+key};
      return {v3,v4,v5};
    };
    return {n,request,requests,a:make("a"),b:make("b")};
  }
  it.each(["auto","freight"] as const)("owner creates and assigns %s, native driver completes evidence and BOL/POD with messaging and GPS",async kind=>{
    const guard=vi.spyOn(globalThis,"fetch").mockImplementation(network);
    try{
      await ownerAction({action:"addUnit",kind:"truck",unitNumber:"TEST-01",driverId:"driver-a",testRun:"dispatch-preview"});
      await fixture(kind,"owner");
      await ownerAction({action:"assign",id:"load-1",truckId:"unit-1",driverId:"driver-a"});
      await fixture(kind,"driver-b");
      const {n,request,a,b,requests}=await clients();
      const read=()=>n.readPhase4Assignments(a.v4,request);
      const ownerRead=async()=>{const s=await ownerSnapshot();return s.loads.find(l=>l.id==="load-1")!;};
      expect((await n.readPhase3Assignments(a.v3,request)).assignments.map((x:any)=>x.id)).toEqual(["load-1"]);expect((await n.readPhase3Assignments(b.v3,request)).assignments.map((x:any)=>x.id)).toEqual(["load-2"]);
      let v4=(await read()).assignments[0];expect(v4.status).toBe("booked");expect(v4.shipmentKind).toBe(kind);expect(JSON.stringify(v4)).not.toMatch(/contactEmail|rateCents|synthetic-contact|invoiceId|signatureKey/);
      let p5=(await n.phase5Client.list(a.v5,request))[0];expect(p5.status).toBe("booked");
      expect((await n.phase5Client.list(b.v5,request)).map((x:any)=>x.id)).toEqual(["load-2"]);
      await expect(n.phase5Client.mutate(a.v5,p5,{action:"start",latitude:36,longitude:-115,accuracy:15,capturedAt:Date.now()},request)).rejects.toMatchObject({code:"gps_locked"});
      v4=(await n.advancePhase4(a.v4,v4,request)).assignments[0];expect((await ownerRead()).status).toBe("en_route");
      p5=(await n.phase5Client.list(a.v5,request))[0];expect(p5.status).toBe("en_route");
      const evidenceRevision=v4.revision;await n.phase5Client.mutate(a.v5,p5,{action:"message",messageId:"driver-msg",text:"TEST heading to pickup"},request);
      await ownerChannel("load-1",{action:"message",driverId:"driver-a",messageId:"dispatch-msg",text:"TEST acknowledged"});
      expect((await n.phase5Client.read(a.v5,p5,request)).messages.map((m:any)=>m.sender)).toEqual(["driver","dispatch"]);
      const gps=await n.phase5Client.mutate(a.v5,p5,{action:"start",latitude:36,longitude:-115,accuracy:15,capturedAt:Date.now()},request);
      expect((await ownerChannel("load-1")).gps).toMatchObject({state:"live",fix:{latitude:36},lease:null});
      expect((await read()).assignments[0].revision).toBe(evidenceRevision);
      // Native UI blocks advancement and signature without evidence; server
      // independently rejects a forged stage mutation.
      await expect(n.advancePhase4(a.v4,v4,request)).rejects.toMatchObject({code:"evidence_locked"});
      const bad=await handleDriverPhase4(new Request(origin+"/api/driver/phase4",{method:"POST",headers:{authorization:"Bearer driver-a","content-type":"application/json"},body:JSON.stringify({action:"advance",id:"load-1",from:"en_route",revision:v4.revision})}),env);
      expect(bad.status).toBe(409);
      for(const phase of ["pickup","delivery"] as const){
        const photo=new Blob([bytes(PHOTO)],{type:"image/jpeg"}),sig=new Blob([bytes(SIGNATURE)],{type:"image/png"});
        v4=(await n.uploadPhase4(a.v4,v4,{phase,kind:"photo",signerName:"",file:photo,size:photo.size},request)).assignments[0];
        v4=(await n.uploadPhase4(a.v4,v4,{phase,kind:"signature",signerName:phase==="pickup"?"TEST Shipper":"TEST Receiver",file:sig,size:sig.size},request)).assignments[0];
        const sealed=clone(strictSignoffs(map("fleetLoads").get("load-1")!)![phase]);
        v4=(await n.advancePhase4(a.v4,v4,request)).assignments[0];
        const pdf=await n.downloadPhase4Document(a.v4,v4,phase,request);
        expect((await PDFDocument.load(pdf)).getPageCount()).toBe(2);
        const view=await ownerRead();expect(view[phase].signerName).toBe(phase==="pickup"?"TEST Shipper":"TEST Receiver");expect(view.status).toBe(phase==="pickup"?"in_transit":"delivered");
        expect(strictSignoffs(map("fleetLoads").get("load-1")!)![phase]).toEqual(sealed);
        if(phase==="pickup"){
          // Explicit stop before delivery. A forgotten session is separately
          // locked at delivery even if its lease has not yet expired.
          const renewed=(await n.phase5Client.list(a.v5,request))[0];
          expect((await n.phase5Client.mutate(a.v5,renewed,{action:"stop",lease:gps.gps.lease},request)).gps.state).toBe("off");
          expect((await n.phase5Client.mutate(a.v5,renewed,{action:"start",latitude:36.2,longitude:-115.2,accuracy:15,capturedAt:Date.now()},request)).gps.state).toBe("live");
        }
      }
      expect((await ownerChannel("load-1")).gps).toEqual({state:"locked",fix:null,lease:null});
      const after=await ownerRead();expect(after.status).toBe("delivered");expect(after.invoiceId).toBe("");
      expect(objects.size).toBe(4);expect(map("fleetInvoices").size).toBe(0);expect(map("fleetLeads").size).toBe(0);
      expect(map("fleetLoads").get("load-2")?.fields.status).toBe("booked");
      expect(writes.every(w=>["fleetLoads","fleetUnits","fleetPhase5Pilot"].includes(w.collection))).toBe(true);
      expect(requests.every(u=>["/api/config","/api/driver/phase3","/api/driver/phase4","/api/driver/phase5"].includes(new URL(u).pathname))).toBe(true);
      expect(guard).not.toHaveBeenCalled();
    }finally{guard.mockRestore();}
  });
  it("actual owner reassignment and deactivation deny old driver across all three phases",async()=>{
    const guard=vi.spyOn(globalThis,"fetch").mockImplementation(network);
    try{
      await ownerAction({action:"addUnit",unitNumber:"TEST-01",driverId:"driver-a",testRun:"dispatch-preview"});await fixture("auto");
      const {n,request,a,b}=await clients();const v4=(await n.readPhase4Assignments(a.v4,request)).assignments[0],p5=(await n.phase5Client.list(a.v5,request))[0];
      await n.phase5Client.mutate(a.v5,p5,{action:"message",messageId:"old-driver",text:"TEST prior thread"},request);
      await ownerAction({action:"assign",id:"load-1",truckId:"unit-1",driverId:"driver-b"});
      expect((await n.readPhase3Assignments(a.v3,request)).assignments).toEqual([]);expect((await n.readPhase4Assignments(a.v4,request)).assignments).toEqual([]);expect(await n.phase5Client.list(a.v5,request)).toEqual([]);
      await expect(n.advancePhase4(a.v4,v4,request)).rejects.toMatchObject({code:"not_assigned"});await expect(n.phase5Client.read(a.v5,p5,request)).rejects.toMatchObject({code:"not_assigned"});
      expect((await n.readPhase4Assignments(b.v4,request)).assignments[0].id).toBe("load-1");expect((await ownerChannel("load-1")).messages).toEqual([]);
      map("drivers").get("driver-b")!.fields.active=false;
      await expect(n.readPhase3Assignments(b.v3,request)).rejects.toMatchObject({code:"driver-not-active"});
      await expect(n.readPhase4Assignments(b.v4,request)).rejects.toMatchObject({code:"driver-not-active"});expect(await n.phase5Client.list(b.v5,request)).toEqual([]);
      expect(guard).not.toHaveBeenCalled();
    }finally{guard.mockRestore();}
  });
});
it("all integrated endpoints deny production before auth or storage even with every flag set",async()=>{
  for(const [path,handler] of [["phase3",handleDriverPhase3],["phase4",handleDriverPhase4],["phase5",handleDriverPhase5]] as const){
    const r=await handler(new Request(origin+"/api/driver/"+path,{headers:{authorization:"Bearer owner"}}),{...env,VERCEL_ENV:"production"});expect(r.status).toBe(404);expect(r.headers.get("cache-control")).toBe("no-store");
  }
  expect(checkFirebaseIdToken).not.toHaveBeenCalled();expect(fsGet).not.toHaveBeenCalled();expect(withTx).not.toHaveBeenCalled();expect(putFileIfAbsent).not.toHaveBeenCalled();
});
