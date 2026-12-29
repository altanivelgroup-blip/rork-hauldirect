import { beforeEach,describe,expect,it,vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { handleDriverPhase4,phase4ImageValid,phase4Settings,strictSignoffs } from "./driver-phase4";
import { PHOTO,SIGNATURE } from "./driver-phase4-fixtures";
import { checkFirebaseIdToken,operatorEmails,serviceAccount } from "./firebase";
import { fsGet,fsQueryEqual,getFile,putFileIfAbsent,withTx,type FsDoc,type Tx,type FieldValue } from "./store";
vi.mock("./firebase",()=>({checkFirebaseIdToken:vi.fn(),operatorEmails:vi.fn(),serviceAccount:vi.fn()}));
vi.mock("./store",async original=>({...await original<typeof import("./store")>(),fsGet:vi.fn(),fsQueryEqual:vi.fn(),getFile:vi.fn(),putFileIfAbsent:vi.fn(),withTx:vi.fn()}));
const env={VERCEL_ENV:"preview",HD_DRIVER_PHASE3_ENABLED:"1",HD_DRIVER_PHASE4_ENABLED:"1",HD_DRIVER_PHASE3_TEST_UIDS:"uid-a,uid-b",HD_DRIVER_PHASE3_TEST_LOAD_IDS:"load-a,load-b"};
const owner="owner@example.invalid",email="test-a@example.invalid",account={project_id:"hauldirect-16e5a",client_email:"fixture@example.invalid",private_key:"not-a-key"};
const ts="2026-12-29T12:00:00.000Z";
const doc=(id:string,fields:Record<string,FieldValue>,rev="rev-1"):FsDoc=>({id,fields,updateTime:rev});
const driver=(id="driver-a",uid="uid-a",address=email)=>doc(id,{name:"TEST Driver",firebaseUid:uid,email:address,emailLower:address,active:true,testRun:"dispatch-preview"});
const load=(id="load-a",driverId="driver-a",status="booked")=>doc(id,{reference:"FL-TEST",status,driverId,testRun:"dispatch-preview",createdBy:owner,shipmentKind:"auto",year:"2024",make:"Fixture",model:"Truck",originCity:"Test pickup",originState:"NV",destCity:"Test delivery",destState:"CA",pickupDate:"2026-12-29",deliveryDate:"2026-12-30",signoffsJson:"{}",rateCents:10000,contactEmail:"PRIVATE CONTACT",invoiceId:"PRIVATE INVOICE"});
const bytes=(s:string)=>new Uint8Array(Buffer.from(s,"base64")).buffer;
let docs:Map<string,FsDoc>,profiles:FsDoc[],objects:Map<string,{bytes:ArrayBuffer;contentType:string}>,patches:Array<Record<string,FieldValue>>,rev:number;
const clone=<T>(value:T):T=>structuredClone(value);
beforeEach(()=>{
  vi.resetAllMocks();docs=new Map([["load-a",load()],["load-b",load("load-b","driver-b")]]);profiles=[driver()];objects=new Map();patches=[];rev=1;
  vi.mocked(checkFirebaseIdToken).mockResolvedValue({ok:true,operator:{uid:"uid-a",email}});
  vi.mocked(serviceAccount).mockReturnValue(account);vi.mocked(operatorEmails).mockReturnValue(new Set([owner]));
  vi.mocked(fsGet).mockImplementation(async(_a,c,id)=>c==="fleetLoads"?clone(docs.get(id)??null):null);
  vi.mocked(fsQueryEqual).mockImplementation(async()=>clone(profiles));
  vi.mocked(getFile).mockImplementation(async key=>objects.get(key)??null);
  vi.mocked(putFileIfAbsent).mockImplementation(async(key,bytes,contentType)=>{if(objects.has(key))throw Error("collision");objects.set(key,{bytes,contentType});});
  vi.mocked(withTx).mockImplementation(async(_a,run)=>{
    const writes:Array<{id:string;values:Record<string,FieldValue>;version:string}>=[];
    const tx:Tx={get:async(c,id)=>c==="fleetLoads"?clone(docs.get(id)??null):null,queryEqual:async()=>clone(profiles),patch:(_c,id,values,version)=>writes.push({id,values,version}),create:()=>{throw Error("unexpected create");}};
    const result=await run(tx);
    for(const w of writes){const d=docs.get(w.id)!;if(w.version!==d.updateTime)throw Error("stale");Object.assign(d.fields,w.values);d.updateTime="rev-"+(++rev);patches.push(w.values);}
    return result;
  });
});
const url="https://preview.example.invalid/api/driver/phase4";
const get=(q="",token="synthetic-token",method="GET")=>new Request(url+q,{method,headers:token?{authorization:"Bearer "+token}:{}});
const update=()=>docs.get("load-a")!.updateTime;
const json=(value:unknown)=>new Request(url,{method:"POST",headers:{authorization:"Bearer synthetic-token","content-type":"application/json"},body:JSON.stringify(value)});
const advance=(from:string,id="load-a",revision=update())=>json({action:"advance",id,revision,from});
function upload(kind:"photo"|"signature",phase:"pickup"|"delivery"="pickup",opts:{id?:string;revision?:string;file?:File;signerName?:string}={}){
  const form=new FormData();form.set("action","evidence");form.set("id",opts.id??"load-a");form.set("revision",opts.revision??update());form.set("phase",phase);form.set("kind",kind);
  form.set("signerName",opts.signerName??(kind==="signature"?"TEST Signer":""));form.set("file",opts.file??new File([bytes(kind==="photo"?PHOTO:SIGNATURE)],kind==="photo"?"test.jpg":"test.png",{type:kind==="photo"?"image/jpeg":"image/png"}));
  return new Request(url,{method:"POST",headers:{authorization:"Bearer synthetic-token"},body:form});
}
const run=(r:Request)=>handleDriverPhase4(r,env);
const ok=async(r:Request)=>{const res=await run(r);const body=await res.json();expect(res.status,JSON.stringify(body)).toBe(200);return body;};
const deny=async(r:Request,status:number,code:string)=>{const res=await run(r);expect(res.status).toBe(status);expect(await res.json()).toMatchObject({ok:false,code});};
const status=(s:string)=>{docs.get("load-a")!.fields.status=s;};
const saved=()=>strictSignoffs(docs.get("load-a")!)!;
function completed(phase:"pickup"|"delivery"){
  const d=docs.get("load-a")!,base=strictSignoffs(d)!;
  const photoKey=`fleet/load-a/${phase}/fixture-photo.jpg`,sigKey=`fleet/load-a/${phase}/fixture-signature.png`;
  objects.set(photoKey,{bytes:bytes(PHOTO),contentType:"image/jpeg"});objects.set(sigKey,{bytes:bytes(SIGNATURE),contentType:"image/png"});
  base[phase]={photos:[{id:"fixture-photo",key:photoKey,by:email,at:ts}],signatureKey:sigKey,signerName:"TEST Signer",signedAt:ts,signedBy:email};
  d.fields.signoffsJson=JSON.stringify(base);
}
describe("preview and identity gates",()=>{
  it.each([{VERCEL_ENV:"production"},{VERCEL_ENV:"development"},{HD_DRIVER_PHASE4_ENABLED:"0"},{HD_DRIVER_PHASE4_ENABLED:undefined},{HD_DRIVER_PHASE3_ENABLED:"0"},{HD_DRIVER_PHASE3_TEST_UIDS:""},{HD_DRIVER_PHASE3_TEST_LOAD_IDS:""}])("blocks before auth/write %o",async(change)=>{
    const e={...env,...change};expect(phase4Settings(e)).toBeNull();const r=await handleDriverPhase4(advance("booked"),e);expect(r.status).toBe(404);expect(checkFirebaseIdToken).not.toHaveBeenCalled();expect(putFileIfAbsent).not.toHaveBeenCalled();
  });
  it("rejects DELETE",async()=>deny(get("","synthetic-token","DELETE"),405,"method_not_allowed"));
  it("requires token",async()=>deny(get("",""),401,"signed_out"));
  it("rejects bad token",async()=>{vi.mocked(checkFirebaseIdToken).mockResolvedValue({ok:false,reason:"wrong_project"});await deny(get(),401,"session_expired");});
  it("rejects wrong-project server account",async()=>{vi.mocked(serviceAccount).mockReturnValue({...account,project_id:"veloz-os"});await deny(get(),503,"pilot_not_connected");});
  it("rejects owner identity",async()=>{vi.mocked(checkFirebaseIdToken).mockResolvedValue({ok:true,operator:{uid:"uid-a",email:owner}});await deny(advance("booked"),403,"not_pilot_driver");expect(patches).toEqual([]);});
  it("rejects inactive or wrong UID profile",async()=>{profiles[0].fields.active=false;await deny(get(),403,"not_pilot_driver");profiles=[driver("driver-a","uid-b")];await deny(get(),403,"not_pilot_driver");});
  it("rejects a non allowlisted UID",async()=>{vi.mocked(checkFirebaseIdToken).mockResolvedValue({ok:true,operator:{uid:"uid-other",email}});await deny(get(),403,"not_pilot_driver");});
  it("rejects other driver and nonallowlisted load from either write or document",async()=>{await deny(advance("booked","load-b"),404,"not_assigned");await deny(upload("photo","pickup",{id:"load-x"}),404,"not_assigned");await deny(get("?id=load-b&document=pickup"),404,"not_assigned");expect(putFileIfAbsent).not.toHaveBeenCalled();});
  it("rejects non-test/owner-placeholder/unauthorized owner record",async()=>{const d=docs.get("load-a")!;d.fields.testRun="";await deny(advance("booked"),404,"not_assigned");d.fields.testRun="dispatch-preview";d.fields.driverId="owner";await deny(advance("booked"),404,"not_assigned");d.fields.driverId="driver-a";d.fields.createdBy="elsewhere@example.invalid";await deny(advance("booked"),404,"not_assigned");});
  it("returns only minimal assigned pilot records",async()=>{
    const body=await ok(get());expect(body).toMatchObject({ok:true,version:1,mode:"phase4_evidence_pilot",driver:{id:"driver-a"},assignments:[{id:"load-a",revision:"rev-1",controls:{advanceTo:"en_route",phase:null,canPhoto:false,canSign:false}}]});
    expect(body.assignments).toHaveLength(1);expect(JSON.stringify(body)).not.toMatch(/PRIVATE|signatureKey|rateCents|load-b/);
    expect(patches).toEqual([]);
  });
});
describe("evidence and status enforcement",()=>{
  it("runs a whole two-phase shipment including real synthetic encoded photos/signatures and generated PDFs",async()=>{
    const initial=update();await ok(advance("booked"));
    expect(docs.get("load-a")!.fields.status).toBe("en_route");expect(update()).not.toBe(initial);
    await deny(advance("en_route"),409,"evidence_required");
    await deny(upload("signature"),409,"evidence_locked");
    await deny(upload("photo","delivery"),409,"phase_locked");
    await ok(upload("photo"));expect(saved().pickup.photos[0].byUid).toBe("uid-a");
    await ok(upload("signature"));expect(saved().pickup).toMatchObject({signedBy:email,signedByUid:"uid-a",signerName:"TEST Signer"});
    const sealed=clone(saved().pickup);const sealedRaw=JSON.parse(String(docs.get("load-a")!.fields.signoffsJson)).pickup;
    await deny(upload("photo"),409,"evidence_locked");await deny(upload("signature"),409,"evidence_locked");
    await deny(get("?id=load-a&document=pickup"),409,"document_locked");
    await ok(advance("en_route"));expect(docs.get("load-a")!.fields.status).toBe("in_transit");
    const bol=await run(get("?id=load-a&document=pickup"));expect(bol.status).toBe(200);expect(bol.headers.get("cache-control")).toBe("private, no-store");expect(bol.headers.get("content-type")).toBe("application/pdf");expect((await PDFDocument.load(await bol.arrayBuffer())).getPageCount()).toBe(2);
    await deny(advance("in_transit"),409,"evidence_required");await deny(upload("photo","pickup"),409,"phase_locked");
    await ok(upload("photo","delivery"));await ok(upload("signature","delivery"));expect(saved().pickup).toEqual(sealed);
    await ok(advance("in_transit"));expect(docs.get("load-a")!.fields.status).toBe("delivered");expect(docs.get("load-a")!.fields.deliveredAt).toBeTruthy();
    const pod=await run(get("?id=load-a&document=delivery"));expect(pod.status).toBe(200);expect((await PDFDocument.load(await pod.arrayBuffer())).getPageCount()).toBe(2);
    await deny(upload("photo","delivery"),409,"phase_locked");await deny(advance("delivered"),409,"evidence_required");
    expect(JSON.parse(String(docs.get("load-a")!.fields.signoffsJson)).pickup).toEqual(sealedRaw);expect(saved().pickup).toEqual(sealed);expect(objects.size).toBe(4);expect(patches.every(p=>!Object.keys(p).some(k=>/invoice|autoSend|driverId|rate/.test(k)))).toBe(true);
  });
  it("requires en-route before capture",async()=>{await deny(upload("photo"),409,"phase_locked");expect(putFileIfAbsent).not.toHaveBeenCalled();});
  it("rejects skipped status or stale revision",async()=>{await deny(advance("in_transit"),409,"stale");await deny(advance("booked","load-a","old-revision"),409,"stale");expect(patches).toEqual([]);});
  it("resubmitted photo with stale revision is not duplicated",async()=>{status("en_route");const revision=update();await ok(upload("photo","pickup",{revision}));await deny(upload("photo","pickup",{revision}),409,"stale");expect(objects.size).toBe(1);expect(saved().pickup.photos).toHaveLength(1);});
  it("does not seal a signature without its stored photo",async()=>{status("en_route");await ok(upload("photo"));objects.clear();await deny(upload("signature"),409,"evidence_unavailable");expect(saved().pickup.signatureKey).toBe("");});
  it("does not advance when a sealed file is missing",async()=>{status("en_route");completed("pickup");objects.delete(saved().pickup.signatureKey);await deny(advance("en_route"),409,"evidence_unavailable");expect(patches).toEqual([]);});
  it("does not deliver when earlier pickup evidence is invalid",async()=>{status("in_transit");completed("delivery");await deny(advance("in_transit"),409,"evidence_held");});
  it("holds metadata with out-of-scope key",async()=>{status("en_route");completed("pickup");const e=saved();e.pickup.photos[0].key="fleet/other/pickup/fixture-photo.jpg";docs.get("load-a")!.fields.signoffsJson=JSON.stringify(e);await deny(advance("en_route"),409,"evidence_held");expect(getFile).not.toHaveBeenCalled();});
  it("holds unknown evidence metadata without rewriting it",async()=>{status("in_transit");completed("pickup");const raw=JSON.parse(String(docs.get("load-a")!.fields.signoffsJson));raw.pickup.auditReference="preserve-me";const original=JSON.stringify(raw);docs.get("load-a")!.fields.signoffsJson=original;await deny(upload("photo","delivery"),409,"evidence_held");expect(docs.get("load-a")!.fields.signoffsJson).toBe(original);expect(putFileIfAbsent).not.toHaveBeenCalled();});
  it("holds legacy already-signed evidence without photo instead of overwriting",async()=>{status("en_route");completed("pickup");const e=saved();e.pickup.photos=[];docs.get("load-a")!.fields.signoffsJson=JSON.stringify(e);await deny(upload("signature"),409,"evidence_locked");await deny(upload("photo"),409,"evidence_locked");});
  it("fails closed if assigned driver changes during storage write",async()=>{
    status("en_route");vi.mocked(putFileIfAbsent).mockImplementationOnce(async(k,b,t)=>{objects.set(k,{bytes:b,contentType:t});docs.get("load-a")!.fields.driverId="driver-b";});
    await deny(upload("photo"),404,"not_assigned");expect(patches).toEqual([]);expect(saved().pickup.photos).toHaveLength(0);
  });
  it("fails closed if driver is deactivated before transaction",async()=>{
    status("en_route");vi.mocked(putFileIfAbsent).mockImplementationOnce(async()=>{profiles[0].fields.active=false;});
    await deny(upload("photo"),403,"not_pilot_driver");expect(patches).toEqual([]);
  });
  it("never records evidence if storage rejects create-only",async()=>{status("en_route");vi.mocked(putFileIfAbsent).mockRejectedValueOnce(Error("secret details"));await deny(upload("photo"),503,"pilot_unavailable");expect(patches).toEqual([]);});
  it("rejects corrupt, oversized, invalid MIME and missing signer evidence",async()=>{status("en_route");
    await deny(upload("photo","pickup",{file:new File(["bad"],"x.jpg",{type:"image/jpeg"})}),422,"invalid_image");
    await deny(upload("photo","pickup",{file:new File([bytes(PHOTO)],"x.png",{type:"image/png"})}),422,"invalid_image");
    await deny(upload("photo","pickup",{file:new File([new Uint8Array(1_700_001)],"x.jpg",{type:"image/jpeg"})}),413,"image_too_large");
    await deny(upload("signature","pickup",{signerName:""}),422,"signer_required");
    expect(putFileIfAbsent).not.toHaveBeenCalled();
  });
  it("rejects actions outside the pilot API",async()=>{await deny(json({action:"assign",id:"load-a",revision:update(),driverId:"driver-b"}),422,"invalid_request");expect(patches).toEqual([]);});
  it("rejects explicit driver override",async()=>deny(json({action:"advance",id:"load-a",revision:update(),from:"booked",driverId:"driver-b"}),422,"invalid_request"));
});
describe("file and document checks",()=>{
  it("accepts fixture JPEG and PNG headers and dimensions",()=>{expect(phase4ImageValid(bytes(PHOTO),"photo")).toBe(true);expect(phase4ImageValid(bytes(SIGNATURE),"signature")).toBe(true);});
  it("rejects huge declared PNG dimensions",()=>{const b=bytes(SIGNATURE);new DataView(b).setUint32(16,500000);expect(phase4ImageValid(b,"signature")).toBe(false);});
  it("rejects mismatched format",()=>expect(phase4ImageValid(bytes(PHOTO),"signature")).toBe(false));
  it("does not release a document for reassigned load after storage read",async()=>{
    status("in_transit");completed("pickup");
    const original=vi.mocked(getFile).getMockImplementation()!;
    vi.mocked(getFile).mockImplementation(async k=>{const value=await original(k);docs.get("load-a")!.fields.driverId="driver-b";return value;});
    await deny(get("?id=load-a&document=pickup"),404,"not_assigned");
  });
  it("blocks a missing photo instead of pretending a document is complete",async()=>{status("in_transit");completed("pickup");objects.delete(saved().pickup.photos[0].key);await deny(get("?id=load-a&document=pickup"),409,"evidence_unavailable");});
  it("rejects unsupported doc query inputs",async()=>{await deny(get("?id=load-a&document=invoice"),422,"invalid_request");await deny(get("?id=load-a&document=pickup&key=secret"),422,"invalid_request");});
});

// Optional cross-repo native HTTP request contract, entirely in process.
const nativePath=process.env.HD_PHASE4_NATIVE_SOURCE_PATH;
describe.skipIf(!nativePath)("actual native client ↔ Phase 4 handler",()=>{
  async function nativeClient(){
    const native=await import(/* @vite-ignore */ nativePath!);
    const identity={uid:"uid-a",email,token:"synthetic-only",claims:{aud:"hauldirect-16e5a",iss:"https://securetoken.google.com/hauldirect-16e5a",sub:"uid-a",email}};
    const input={apiOrigin:native.APPROVED_PHASE4_PREVIEW_ORIGINS[0],identity};
    const request=async(url:string,init:RequestInit)=>{
      const req=new Request(url,init);
      if(new URL(url).pathname==="/api/config"){expect(req.headers.has("authorization")).toBe(false);return Response.json({mode:"live",firebase:{projectId:"hauldirect-16e5a",authDomain:"hauldirect-16e5a.firebaseapp.com"}});}
      expect(new URL(url).pathname).toBe("/api/driver/phase4");return handleDriverPhase4(req,env);
    };
    return {native,input,request};
  }
  it("actual native client reads, advances, uploads both phases and fetches document PDFs from the actual handler",async()=>{
    const {native,input,request}=await nativeClient();
    let s=await native.readPhase4Assignments(input,request),a=s.assignments[0];expect(a.id).toBe("load-a");
    s=await native.advancePhase4(input,a,request);a=s.assignments[0];expect(a.status).toBe("en_route");
    for(const phase of ["pickup","delivery"] as const){
      const photo=new Blob([bytes(PHOTO)],{type:"image/jpeg"}),signature=new Blob([bytes(SIGNATURE)],{type:"image/png"});
      s=await native.uploadPhase4(input,a,{phase,kind:"photo",signerName:"",file:photo,size:photo.size},request);a=s.assignments[0];
      expect(a[phase].photoCount).toBe(1);expect(a.controls.canSign).toBe(true);
      s=await native.uploadPhase4(input,a,{phase,kind:"signature",signerName:"TEST Signer",file:signature,size:signature.size},request);a=s.assignments[0];
      expect(a[phase].complete).toBe(true);
      s=await native.advancePhase4(input,a,request);a=s.assignments[0];
      const document=await native.downloadPhase4Document(input,a,phase,request);
      expect((await PDFDocument.load(document)).getPageCount()).toBe(2);
    }
    expect(a.status).toBe("delivered");expect(objects.size).toBe(4);
  });
  it("rejects stale native mutation without a second upload",async()=>{
    const {native,input,request}=await nativeClient();
    status("en_route");const a=(await native.readPhase4Assignments(input,request)).assignments[0],file=new Blob([bytes(PHOTO)],{type:"image/jpeg"});
    const upload={phase:"pickup",kind:"photo",signerName:"",file,size:file.size};
    await native.uploadPhase4(input,a,upload,request);
    await expect(native.uploadPhase4(input,a,upload,request)).rejects.toMatchObject({code:"stale"});
    expect(objects.size).toBe(1);
  });
  it("rejects mutation after owner reassignment",async()=>{
    const {native,input,request}=await nativeClient();
    const a=(await native.readPhase4Assignments(input,request)).assignments[0];
    docs.get("load-a")!.fields.driverId="driver-b";
    await expect(native.advancePhase4(input,a,request)).rejects.toMatchObject({code:"not_assigned"});expect(patches).toEqual([]);
  });
});
