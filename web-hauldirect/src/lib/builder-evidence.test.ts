import { describe, expect, it } from "vitest";
import { BuilderEvidence } from "./builder-evidence";
import { builderAction, builderSnapshot } from "./builder-preview";
import { previewDriverView, previewRoster, sampleDriver } from "./builder-drivers";
import { OWNER_DRIVER } from "./fleet";
import { phaseComplete } from "./evidence";
import type { EvidenceInput } from "./evidence";
const driver = sampleDriver();
const other = {...driver,id:"preview-driver-2",name:"Other test driver"};
const freight = {action:"createLoad",shipmentKind:"freight",commodity:"Test cargo",freightCategory:"general",freightWeightLbs:"1250",originStreet:"1 Test St",originCity:"Las Vegas",originState:"NV",destStreet:"2 Test St",destCity:"Phoenix",destState:"AZ",pickupDate:"2026-12-28",deliveryDate:"2026-12-29",rateCents:80000,loadedMiles:300,deadheadMiles:20,truckId:"preview-truck-1",equipment:"hotshot",driverId:driver.id};
const jpg = () => new File([new Uint8Array([255,216,255,224,255,217])],"photo.jpg",{type:"image/jpeg"});
const png = () => new File([Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==","base64"))],"signature.png",{type:"image/png"});
function setup() {
  const state = {data:builderAction(previewRoster(builderSnapshot(),[driver,other]),freight),profiles:[driver,other],actor:driver.id};
  const store = new BuilderEvidence();
  const id=state.data.loads[0].id;
  const commit=(next:typeof state.data)=>{state.data=next;};
  const save=(phase:EvidenceInput["phase"],kind:EvidenceInput["kind"],file=kind==="photo"?jpg():png(),actor=state.actor)=>store.save(()=>state,actor,{id,phase,kind,file,signerName:"Test customer"},commit);
  const advance=()=>commit(builderAction(state.data,{action:"advance",id,from:state.data.loads[0].status}));
  const read=(key:string)=>store.read(state.data,state.profiles,state.actor,id,key);
  const load=()=>state.data.loads[0];
  return {state,store,id,save,advance,read,load};
}
describe("isolated driver evidence round trip",()=>{
  it("protects and mirrors pickup / delivery evidence, advancing only with that phase complete",async()=>{
    const t=setup(); t.advance();
    await expect(t.save("pickup","signature")).rejects.toThrow("photo");
    await expect(t.save("delivery","photo")).rejects.toThrow("in transit");
    expect(t.advance).toThrow();
    await t.save("pickup","photo"); await t.save("pickup","signature");
    const sealed=structuredClone(t.load().pickup);
    expect(sealed.signedBy).toBe(driver.name);
    expect(phaseComplete(sealed)).toBe(true);
    expect(t.read(sealed.photos[0].key).type).toBe("image/jpeg");
    await expect(t.save("pickup","signature")).rejects.toThrow("already signed");
    await expect(t.save("pickup","photo")).rejects.toThrow("already signed");
    t.state.actor=OWNER_DRIVER;
    expect(t.read(sealed.signatureKey).type).toBe("image/png");
    expect(t.load().pickup).toEqual(sealed);
    t.state.actor=driver.id; t.advance();
    expect(t.load().status).toBe("in_transit"); expect(t.advance).toThrow();
    await t.save("delivery","photo"); await t.save("delivery","signature"); t.advance();
    expect(t.load().status).toBe("delivered"); expect(t.load().pickup).toEqual(sealed);
    expect(t.load().delivery.signatureKey).not.toBe(sealed.signatureKey);
    expect(t.state.data.invoices).toEqual([]); expect(t.state.data.sending).toEqual({email:false,sms:false});
    expect(t.advance).toThrow("already delivered");
  });
  it("denies unrelated and inactive drivers, guessed keys, and files from another session",async()=>{
    const t=setup(); await t.save("pickup","photo"); const key=t.load().pickup.photos[0].key;
    expect(()=>t.read("guessed-key")).toThrow();
    t.state.actor=other.id; await expect(t.save("pickup","photo")).rejects.toThrow("available"); expect(()=>t.read(key)).toThrow();
    t.state.actor=driver.id; t.state.profiles=[{...driver,active:false},other];
    await expect(t.save("pickup","photo")).rejects.toThrow("inactive"); expect(()=>t.read(key)).toThrow();
    t.state.actor=OWNER_DRIVER; expect(()=>new BuilderEvidence().read(t.state.data,t.state.profiles,OWNER_DRIVER,t.id,key)).toThrow();
  });
  it("rejects empty or mislabelled image bytes without recording a photo",async()=>{
    const t=setup(); await expect(t.save("pickup","photo",new File([],"empty.jpg",{type:"image/jpeg"}))).rejects.toThrow("empty");
    await expect(t.save("pickup","photo",new File(["not an image"],"fake.jpg",{type:"image/jpeg"}))).rejects.toThrow("contents");
    expect(t.load().pickup.photos).toHaveLength(0);
  });
  it("rejects role change and reassignment while the file is being prepared",async()=>{
    const t=setup(); const first=t.save("pickup","photo"); t.state.actor=other.id; await expect(first).rejects.toThrow("role changed");
    t.state.actor=driver.id; const second=t.save("pickup","photo"); t.state.data=builderAction(t.state.data,{action:"assign",id:t.id,truckId:"preview-truck-1",driverId:other.id});
    await expect(second).rejects.toThrow("available"); expect(t.load().pickup.photos).toHaveLength(0);
    expect(previewDriverView(t.state.data,t.state.profiles,driver.id).loads).toHaveLength(0);
  });
  it("preserves simultaneous photos without overwriting either",async()=>{
    const t=setup(); await Promise.all([t.save("pickup","photo"),t.save("pickup","photo")]);
    expect(t.load().pickup.photos).toHaveLength(2); expect(new Set(t.load().pickup.photos.map(p=>p.key)).size).toBe(2);
  });
  it("enforces the 12-image cap without changing existing evidence",async()=>{
    const t=setup(); for(let i=0;i<12;i++) await t.save("pickup","photo");
    await expect(t.save("pickup","photo")).rejects.toThrow("12 photos"); expect(t.load().pickup.photos).toHaveLength(12);
  });
});
