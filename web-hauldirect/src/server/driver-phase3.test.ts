import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { handleDriverPhase3,phase3Settings,phase3DriverProfile,phase3Assignment } from "./driver-phase3";
import { checkFirebaseIdToken,operatorEmails,serviceAccount } from "./firebase";
import { fsGet,fsQueryEqual,type FsDoc } from "./store";

vi.mock("./firebase",()=>({checkFirebaseIdToken:vi.fn(),operatorEmails:vi.fn(),serviceAccount:vi.fn()}));
vi.mock("./store",async original=>({...await original<typeof import("./store")>(),fsGet:vi.fn(),fsQueryEqual:vi.fn()}));
const env={VERCEL_ENV:"preview",HD_DRIVER_PHASE3_ENABLED:"1",HD_DRIVER_PHASE3_TEST_UIDS:"uid-a,uid-b",HD_DRIVER_PHASE3_TEST_LOAD_IDS:"load-a,load-b,load-c"};
const email="pilot-a@example.invalid", owner="owner@example.invalid";
const driverDoc=(id="driver-a",uid="uid-a",address=email):FsDoc=>({id,updateTime:"time",fields:{
  firebaseUid:uid,email:address,emailLower:address,active:true,name:"TEST Driver",testRun:"dispatch-preview",phone:"PRIVATE PHONE",
}});
const loadDoc=(id="load-a",driverId="driver-a"):FsDoc=>({id,updateTime:"time",fields:{
  driverId,reference:"FL-TEST",status:"en_route",shipmentKind:"auto",year:"2024",make:"Fixture",model:"Truck",
  originCity:"Fixture Pickup",originState:"NV",destCity:"Fixture Delivery",destState:"CA",pickupDate:"2026-12-29",deliveryDate:"2026-12-30",
  testRun:"dispatch-preview",createdBy:owner,contactEmail:"PRIVATE CONTACT",rateCents:12345,invoiceId:"PRIVATE INVOICE",originStreet:"PRIVATE STREET",vin:"PRIVATE VIN",
  signoffsJson:JSON.stringify({pickup:{photos:[{key:`fleet/${id}/pickup/test-photo.jpg`},{key:`fleet/${id}/pickup/test-photo.jpg`}],signerName:"PRIVATE SIGNER",signedAt:"2026-12-29T12:00:00Z",signatureKey:`fleet/${id}/pickup/test-signature.png`}}),
}});
const request=(token="test-token",query="",method="GET")=>new Request("https://fixture.invalid/api/driver/phase3"+query,{method,headers:token?{authorization:"Bearer "+token}:{}});
const read=async(r:Response)=>({status:r.status,body:await r.json()});
const account={project_id:"hauldirect-16e5a",client_email:"test@example.invalid",private_key:"fixture-only"};
beforeEach(()=>{
  vi.resetAllMocks();
  vi.mocked(checkFirebaseIdToken).mockResolvedValue({ok:true,operator:{uid:"uid-a",email}});
  vi.mocked(operatorEmails).mockReturnValue(new Set([owner]));
  vi.mocked(serviceAccount).mockReturnValue(account);
  vi.mocked(fsQueryEqual).mockResolvedValue([driverDoc()]);
  vi.mocked(fsGet).mockImplementation(async(_account,collection,id)=>collection==="fleetLoads"?
    id==="load-a"?loadDoc():id==="load-b"?loadDoc("load-b","driver-b"):null:null);
});
afterEach(()=>vi.clearAllMocks());
describe("Phase 3 preview gates",()=>{
  it.each([
    {VERCEL_ENV:"production"},{VERCEL_ENV:"development"},{VERCEL_ENV:undefined},{HD_DRIVER_PHASE3_ENABLED:undefined},
    {HD_DRIVER_PHASE3_ENABLED:"true"},{HD_DRIVER_PHASE3_TEST_UIDS:""},{HD_DRIVER_PHASE3_TEST_LOAD_IDS:""},
    {HD_DRIVER_PHASE3_TEST_UIDS:"uid-a,uid-a"},{HD_DRIVER_PHASE3_TEST_LOAD_IDS:"../../fleet"},{HD_DRIVER_PHASE3_TEST_UIDS:"uid-a,uid-b,uid-c,uid-d,uid-e,uid-f"},
  ])("fails closed before auth or database for invalid settings %o",async change=>{
    expect(phase3Settings({...env,...change})).toBeNull();
    expect((await handleDriverPhase3(request(),{...env,...change})).status).toBe(404);
    expect(checkFirebaseIdToken).not.toHaveBeenCalled();expect(fsGet).not.toHaveBeenCalled();expect(fsQueryEqual).not.toHaveBeenCalled();
  });
  it("rejects mutations",async()=>{expect((await handleDriverPhase3(request("token","","POST"),env)).status).toBe(405);expect(fsGet).not.toHaveBeenCalled();});
  it("rejects caller-provided IDs",async()=>{expect((await handleDriverPhase3(request("token","?driverId=driver-b"),env)).status).toBe(400);expect(checkFirebaseIdToken).not.toHaveBeenCalled();});
  it("requires bearer",async()=>{expect((await handleDriverPhase3(request(""),env)).status).toBe(401);expect(fsQueryEqual).not.toHaveBeenCalled();});
  it("denies invalid or wrong-project token",async()=>{vi.mocked(checkFirebaseIdToken).mockResolvedValue({ok:false,reason:"wrong_project"});expect((await handleDriverPhase3(request(),env)).status).toBe(401);expect(fsQueryEqual).not.toHaveBeenCalled();});
  it("rejects a non-pilot UID even with valid token",async()=>{vi.mocked(checkFirebaseIdToken).mockResolvedValue({ok:true,operator:{uid:"uid-other",email}});expect((await handleDriverPhase3(request(),env)).status).toBe(403);expect(fsGet).not.toHaveBeenCalled();});
  it("rejects operator identity even if UID is allowed",async()=>{vi.mocked(checkFirebaseIdToken).mockResolvedValue({ok:true,operator:{uid:"uid-a",email:owner}});expect((await handleDriverPhase3(request(),env)).status).toBe(403);expect(fsQueryEqual).not.toHaveBeenCalled();});
  it("rejects missing operator configuration",async()=>{vi.mocked(operatorEmails).mockReturnValue(new Set());expect((await handleDriverPhase3(request(),env)).status).toBe(403);expect(fsQueryEqual).not.toHaveBeenCalled();});
  it("rejects other Firebase server project",async()=>{vi.mocked(serviceAccount).mockReturnValue({...account,project_id:"veloz-os"});expect((await handleDriverPhase3(request(),env)).status).toBe(503);expect(fsQueryEqual).not.toHaveBeenCalled();});
  it("rejects disconnected backend",async()=>{vi.mocked(serviceAccount).mockReturnValue(null);expect((await handleDriverPhase3(request(),env)).status).toBe(503);expect(fsQueryEqual).not.toHaveBeenCalled();});
});
describe("driver identity",()=>{
  it.each([
    ["inactive",{active:false}],["wrong UID",{firebaseUid:"uid-b"}],["blank UID",{firebaseUid:""}],
    ["wrong email",{email:"wrong@example.invalid"}],["wrong lowercase email",{emailLower:"wrong@example.invalid"}],
    ["not designated test",{testRun:""}],["not named test",{name:"Real driver"}],["blank name",{name:""}],
  ])("blocks %s",async(_name,fields)=>{
    const d=driverDoc();Object.assign(d.fields,fields);vi.mocked(fsQueryEqual).mockResolvedValue([d]);
    expect((await handleDriverPhase3(request(),env)).status).toBe(403);expect(fsGet).not.toHaveBeenCalled();
  });
  it("blocks a record using the shared owner placeholder",()=>expect(phase3DriverProfile([driverDoc("owner")],"uid-a",email)).toBeNull());
  it("blocks missing profile",async()=>{vi.mocked(fsQueryEqual).mockResolvedValue([]);expect((await handleDriverPhase3(request(),env)).status).toBe(403);});
  it("blocks duplicate UID including inactive duplicate",async()=>{const d=driverDoc("driver-other");d.fields.active=false;vi.mocked(fsQueryEqual).mockResolvedValue([driverDoc(),d]);expect((await handleDriverPhase3(request(),env)).status).toBe(403);});
  it("drops results if driver deactivated while reading",async()=>{vi.mocked(fsQueryEqual).mockResolvedValueOnce([driverDoc()]).mockResolvedValueOnce([]);expect((await handleDriverPhase3(request(),env)).status).toBe(403);});
});
describe("assigned load projection",()=>{
  it("returns only own explicitly allowed pilot record and minimal data",async()=>{
    const r=await handleDriverPhase3(request(),env),{status,body}=await read(r);
    expect(status).toBe(200);expect(r.headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({ok:true,version:1,mode:"phase3_read_only",projectId:"hauldirect-16e5a",driver:{uid:"uid-a",id:"driver-a"},assignments:[{id:"load-a",driverId:"driver-a",pickup:{photoCount:1,signatureRecorded:true,complete:true},delivery:{photoCount:0,signatureRecorded:false,complete:false}}]});
    expect(body.assignments).toHaveLength(1);expect(JSON.stringify(body)).not.toMatch(/PRIVATE|fleet\/|load-b|rateCents|invoiceId|signerName|originStreet/);
    expect(vi.mocked(fsQueryEqual).mock.calls.every(c=>c[1]==="drivers"&&c[2]==="firebaseUid"&&c[3]==="uid-a"&&c[4]===2)).toBe(true);
    expect(vi.mocked(fsGet).mock.calls.every(c=>c[1]==="fleetLoads"&&["load-a","load-b","load-c"].includes(c[2]))).toBe(true);
  });
  it("returns different driver assignment without seeing the first driver's record",async()=>{
    const bEmail="pilot-b@example.invalid";
    vi.mocked(checkFirebaseIdToken).mockResolvedValue({ok:true,operator:{uid:"uid-b",email:bEmail}});
    vi.mocked(fsQueryEqual).mockResolvedValue([driverDoc("driver-b","uid-b",bEmail)]);
    const {body}=await read(await handleDriverPhase3(request(),env));expect(body.assignments.map((x:{id:string})=>x.id)).toEqual(["load-b"]);
  });
  const profile=phase3DriverProfile([driverDoc()],"uid-a",email)!;
  it.each([
    ["other assigned",{driverId:"driver-b"}],["owner placeholder",{driverId:"owner"}],["not test",{testRun:""}],
    ["unauthorized owner",{createdBy:"other@example.invalid"}],["unknown status",{status:"fake"}],["no reference",{reference:""}],
  ])("holds %s",(_name,fields)=>{
    const d=loadDoc();Object.assign(d.fields,fields);
    expect(phase3Assignment(d,profile,new Set([owner]),["load-a"])).toBeNull();
  });
  it("holds record outside allowed IDs",()=>expect(phase3Assignment(loadDoc("load-real"),profile,new Set([owner]),["load-a"])).toBeNull());
  it("holds a reassigned shipment when re-read",async()=>{
    vi.mocked(fsGet).mockResolvedValueOnce(loadDoc()).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(loadDoc("load-a","driver-b"));
    const {body}=await read(await handleDriverPhase3(request(),env));expect(body.assignments).toEqual([]);
  });
  it("ignores invalid evidence keys and malformed signoffs",()=>{
    const d=loadDoc();d.fields.signoffsJson=JSON.stringify({pickup:{photos:[{key:"fleet/other/pickup/x.jpg"}],signatureKey:"fleet/load-a/delivery/x.png",signerName:"TEST",signedAt:"not-date"}});
    expect(phase3Assignment(d,profile,new Set([owner]),["load-a"])?.pickup).toEqual({photoCount:0,signatureRecorded:false,complete:false});
    d.fields.signoffsJson="{not json";expect(phase3Assignment(d,profile,new Set([owner]),["load-a"])?.pickup.complete).toBe(false);
  });
  it("does not leak backend exceptions",async()=>{vi.mocked(fsGet).mockRejectedValue(new Error("PRIVATE Firebase details"));expect(await read(await handleDriverPhase3(request(),env))).toEqual({status:503,body:{ok:false,code:"pilot_unavailable"}});});
});

// Optional cross-repository contract. Run with the exact native draft's
// connection.ts path; native source is not a web production dependency.
const nativePath = process.env.HD_PHASE3_NATIVE_SOURCE_PATH;
describe.skipIf(!nativePath)("native ↔ web Phase 3 contract (synthetic only)",()=>{
  async function connect(uid="uid-a",address=email){
    const native=await import(/* @vite-ignore */ nativePath!);
    const identity={uid,email:address,token:"synthetic-only",claims:{aud:"hauldirect-16e5a",iss:"https://securetoken.google.com/hauldirect-16e5a",sub:uid,email:address}};
    const result=await native.readPhase3Assignments({apiOrigin:native.APPROVED_PHASE3_PREVIEW_ORIGINS[0],identity},async (url:string,init:RequestInit)=>{
      const req=new Request(url,init);
      if (new URL(url).pathname==="/api/config") {
        expect(req.headers.has("authorization")).toBe(false);
        return Response.json({mode:"live",firebase:{projectId:"hauldirect-16e5a",authDomain:"hauldirect-16e5a.firebaseapp.com"}});
      }
      expect(new URL(url).pathname).toBe("/api/driver/phase3");
      return handleDriverPhase3(req,env);
    });
    return result;
  }
  it("decodes the actual server response for driver A and evidence without keys",async()=>{
    const response=await connect();
    expect(response).toMatchObject({driver:{id:"driver-a"},assignments:[{id:"load-a",pickup:{photoCount:1,signatureRecorded:true,complete:true}}]});
    expect(JSON.stringify(response)).not.toMatch(/PRIVATE|fleet\/|load-b/);
  });
  it("uses the correct separate identity and reassignment snapshot",async()=>{
    const address="pilot-b@example.invalid";
    vi.mocked(checkFirebaseIdToken).mockResolvedValue({ok:true,operator:{uid:"uid-b",email:address}});
    vi.mocked(fsQueryEqual).mockResolvedValue([driverDoc("driver-b","uid-b",address)]);
    expect((await connect("uid-b",address)).assignments.map((a:{id:string})=>a.id)).toEqual(["load-b"]);
    vi.mocked(fsGet).mockResolvedValue(null);
    expect((await connect("uid-b",address)).assignments).toEqual([]);
  });
  it("client rejects disabled driver on a fresh request",async()=>{
    vi.mocked(fsQueryEqual).mockResolvedValue([]);
    await expect(connect()).rejects.toMatchObject({code:"driver-not-active"});
  });
});
