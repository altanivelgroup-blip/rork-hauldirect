import {describe,it,expect} from "vitest";
import {canEditDispatch,canEditDispatchField,dispatchEditPatch,dispatchEditValues} from "./dispatch-edit";
import {emptySignoff} from "./fleet";
import type { FleetLoad } from "./fleet";

const load: FleetLoad = {
  id:"fixture",reference:"TEST-001",shipmentKind:"freight",
  originCity:"Las Vegas",originState:"NV",originStreet:"Test origin",
  destCity:"Henderson",destState:"NV",destStreet:"Test destination",
  pickupDate:"2026-12-30",pickupStart:"09:00",pickupEnd:"10:00",
  deliveryDate:"2026-12-31",deliveryStart:"12:00",deliveryEnd:"15:00",
  equipment:"hotshot",vin:"",year:"",make:"",model:"",commodity:"TEST freight",
  rateCents:12000,loadedMiles:30,deadheadMiles:0,truckId:"test-truck",driverId:"test-driver",
  status:"booked",contact:{name:"",email:"",phone:"",lang:"en",autoSend:false},invoiceId:"",
  pickup:emptySignoff(),delivery:emptySignoff(),
};
describe("dispatcher clerical corrections",()=>{
  it("updates only changed approved dates, hours and clerical fields",()=>{
    const patch=dispatchEditPatch(load,{deliveryDate:load.deliveryDate,deliveryStart:load.deliveryStart,destCity:load.destCity},{deliveryDate:"2027-01-01",deliveryStart:"11:00",destCity:"Boulder City"});
    expect(patch).toEqual({deliveryDate:"2027-01-01",deliveryStart:"11:00",destCity:"Boulder City"});
    expect(dispatchEditValues(load).deliveryDate).toBe("2026-12-31");
  });
  it("rejects direct writes to VIN, status, signatures, billing, rates and assignment",()=>{
    for(const k of ["vin","status","signoffsJson","invoiceId","rateCents","driverId","truckId","autoSend","__proto__"]){
      expect(()=>dispatchEditPatch(load,{[k]:"before"},{[k]:"after"})).toThrow();
    }
  });
  it("checks stale field values and exact optimistic edit keys",()=>{
    expect(()=>dispatchEditPatch(load,{destCity:"Stale"},{destCity:"New city"})).toThrow(/changed/);
    expect(()=>dispatchEditPatch(load,{originCity:"Las Vegas"},{destCity:"New city"})).toThrow();
    expect(()=>dispatchEditPatch(load,{destCity:load.destCity},{destCity:123})).toThrow();
  });
  it("rejects non-existent dates, reversed appointment and delivery windows",()=>{
    for(const [key,v] of [["pickupDate","2026-02-30"],["deliveryDate","2026-12-29"],["deliveryStart","16:00"],["pickupStart","25:00"]]) {
      expect(()=>dispatchEditPatch(load,{[key]:load[key as keyof FleetLoad]},{[key]:v})).toThrow();
    }
  });
  it("locks picked-up route details but permits a future delivery appointment until delivery evidence exists",()=>{
    const inTransit={...load,status:"in_transit" as const};
    expect(canEditDispatchField(inTransit,"originCity")).toBe(false);
    expect(canEditDispatchField(inTransit,"destCity")).toBe(false);
    expect(canEditDispatchField(inTransit,"pickupDate")).toBe(false);
    expect(dispatchEditPatch(inTransit,{deliveryStart:"12:00"},{deliveryStart:"13:00"})).toEqual({deliveryStart:"13:00"});
    const pickup={...load,pickup:{...emptySignoff(),photos:[{id:"p",key:"private",by:"test",at:"now"}]}};
    expect(()=>dispatchEditPatch(pickup,{originCity:"Las Vegas"},{originCity:"Other"})).toThrow(/protected/);
    expect(()=>dispatchEditPatch(pickup,{destCity:"Henderson"},{destCity:"Other"})).toThrow(/protected/);
    expect(canEditDispatch({...inTransit,delivery:{...emptySignoff(),signatureKey:"signed"}})).toBe(false);
  });
  it("locks delivered or invoiced shipments, including malformed evidence",()=>{
    expect(canEditDispatch({...load,status:"delivered"})).toBe(false);
    expect(canEditDispatch({...load,invoiceId:"invoice"})).toBe(false);
    expect(canEditDispatch({...load,delivery:{...emptySignoff(),photos:null as unknown as []}})).toBe(false);
  });
});
