import { describe,expect,it } from "vitest";
import { assertPreviewAction, previewDriverView, previewMessage, previewRoster, sampleDriver, savePreviewDriver } from "./builder-drivers";
import { builderAction,builderSnapshot } from "./builder-preview";
import { OWNER_DRIVER } from "./fleet";

const freight={action:"createLoad",shipmentKind:"freight",commodity:"Test cargo",freightCategory:"general",freightWeightLbs:"1250",
  originStreet:"1 Test St",originCity:"Las Vegas",originState:"NV",destStreet:"2 Test St",destCity:"Phoenix",destState:"AZ",
  pickupDate:"2026-12-28",deliveryDate:"2026-12-29",rateCents:80000,loadedMiles:300,deadheadMiles:20,truckId:"preview-truck-1",equipment:"hotshot"};
const seed=sampleDriver();
describe("isolated driver review",()=>{
  it("creates and edits fictional profiles with no email or password, preserving identity and availability",()=>{
    const profiles=savePreviewDriver([seed],{name:"Second Test Driver",email:"",phone:"",carrier:"Test Carrier",truck:"Test Truck",trailer:"Test Trailer"});
    expect(profiles).toHaveLength(2);expect(profiles[1].active).toBe(true);
    const edited=savePreviewDriver(profiles,{...profiles[1],name:"Edited Driver"},profiles[1].id);
    expect(edited[1]).toMatchObject({name:"Edited Driver",id:profiles[1].id,available:true});
    expect(()=>savePreviewDriver(profiles,{...seed,email:seed.email})).toThrow("already");
  });
  it("shows only active drivers in assignment options and denies inactive driver entry",()=>{
    const inactive={...seed,active:false};
    expect(previewRoster(builderSnapshot(),[inactive]).drivers).toEqual([]);
    expect(()=>previewDriverView(builderSnapshot(),[inactive],seed.id)).toThrow();
    expect(()=>builderAction(previewRoster(builderSnapshot(),[inactive]),{...freight,driverId:seed.id})).toThrow();
  });
  it("filters driver view, redacts private billing contacts, then switches back to all loads",()=>{
    const start=previewRoster(builderSnapshot(),[seed]);
    const mine=builderAction(start,{...freight,driverId:seed.id,contactName:"Private contact",contactEmail:"test@example.invalid"});
    const all=builderAction(mine,{...freight,driverId:OWNER_DRIVER});
    const view=previewDriverView(all,[seed],seed.id);
    expect(view.me).toEqual({role:"driver",driverId:seed.id,name:seed.name});
    expect(view.loads).toHaveLength(1);expect(view.loads[0].contact.email).toBe("");
    expect(view.kpis).toBeNull();expect(view.invoices).toEqual([]);expect(view.leads).toEqual([]);
    expect(previewDriverView(all,[seed],OWNER_DRIVER).loads).toHaveLength(2);
  });
  it("allows only an assigned shipment advance, not create, equipment modification or assignment",()=>{
    const all=builderAction(builderAction(previewRoster(builderSnapshot(),[seed]),{...freight,driverId:seed.id}),{...freight,driverId:OWNER_DRIVER});
    expect(()=>assertPreviewAction(all,[seed],seed.id,{action:"advance",id:all.loads[0].id})).not.toThrow();
    expect(()=>assertPreviewAction(all,[seed],seed.id,{action:"advance",id:all.loads[1].id})).toThrow();
    for(const action of ["createLoad","assign","addUnit","unitStatus","sendInvoice"])expect(()=>assertPreviewAction(all,[seed],seed.id,{action,id:all.loads[0].id})).toThrow();
  });
  it("supports two-way messages with the actual selected test role, and rejects unrelated shipments",()=>{
    const all=builderAction(builderAction(previewRoster(builderSnapshot(),[seed]),{...freight,driverId:seed.id}),{...freight,driverId:OWNER_DRIVER});
    const driver=previewDriverView(all,[seed],seed.id);
    const id=all.loads[0].id;
    expect(previewMessage(all,id,"one","Ready for pickup")).toMatchObject({sender:"owner",text:"Ready for pickup"});
    expect(previewMessage(driver,id,"two","On my way")).toMatchObject({sender:"driver",senderName:seed.name,text:"On my way"});
    expect(()=>previewMessage(driver,all.loads[1].id,"three","Not mine")).toThrow();
  });
  it("allows dispatch to reassign a load without altering its delivery state",()=>{
    const start=previewRoster(builderSnapshot(),[seed]);
    const data=builderAction(start,{...freight,driverId:OWNER_DRIVER});
    const reassigned=builderAction(data,{action:"assign",id:data.loads[0].id,truckId:"preview-truck-1",driverId:seed.id});
    expect(reassigned.loads[0]).toMatchObject({driverId:seed.id,status:"booked"});
    expect(previewDriverView(reassigned,[seed],seed.id).loads).toHaveLength(1);
  });
});
