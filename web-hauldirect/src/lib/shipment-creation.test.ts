import {describe,expect,it} from "vitest";
import {kindOf,loadAssignment,readiness,shipmentPayload} from "./shipment-creation";
import type {FleetSnapshot,FleetUnit} from "./fleet";
const unit:FleetUnit={id:"truck",kind:"truck",unitNumber:"1",specs:"",status:"available",driverId:"owner",onLoad:false};
const snapshot={drivers:[]} as unknown as FleetSnapshot;
const common={originStreet:"Test pickup",originCity:"Las Vegas",originState:"NV",destStreet:"Test delivery",destCity:"Henderson",destState:"NV",pickupDate:"2026-12-28",deliveryDate:"2026-12-29",rate:"100",loadedMiles:"20",deadheadMiles:"5",equipment:"wedge3"};
const auto={...common,vin:"1HGCM82633A004352",year:"2003",make:"Honda",model:"Accord"};
const freight={...common,commodity:"Pallets",freightCategory:"general",freightWeightLbs:"500"};
const assignment=loadAssignment({},[unit],snapshot,true);
describe("dedicated shipment workspace validation",()=>{
 it("permits a ready auto or freight load with its own required fields",()=>{
   expect(readiness(auto,"auto","en",assignment).every(x=>x.ok)).toBe(true);
   expect(readiness(freight,"freight","es",assignment).every(x=>x.ok)).toBe(true);
 });
 it("never carries hidden values from one mode into the other",()=>{
   const both={...auto,...freight};
   expect(shipmentPayload(both,"auto")).not.toHaveProperty("freightWeightLbs");
   expect(shipmentPayload(both,"auto")).not.toHaveProperty("commodity");
   expect(shipmentPayload(both,"freight")).not.toHaveProperty("vin");
   expect(shipmentPayload(both,"freight")).not.toHaveProperty("year");
 });
 it("rejects missing freight weight, auto VIN, and incomplete dates",()=>{
   expect(readiness({...freight,freightWeightLbs:"0"},"freight","en",assignment).some(x=>!x.ok)).toBe(true);
   expect(readiness({...auto,vin:"INVALID"},"auto","en",assignment).some(x=>!x.ok)).toBe(true);
   expect(readiness({...auto,deliveryDate:"2026-12-27"},"auto","en",assignment).some(x=>!x.ok)).toBe(true);
 });
 it("requires an available assigned truck without a separate driver account",()=>{
   expect(loadAssignment({},[unit],snapshot,true)).toMatchObject({truckOK:true,driverOK:true,driverId:"owner"});
   expect(loadAssignment({},[],snapshot,true).truckOK).toBe(false);
   expect(loadAssignment({},[{...unit,status:"maintenance"}],snapshot,true).truckOK).toBe(false);
 });
 it("does not report ready when the assigned driver is inactive",()=>{
   const assigned={...unit,driverId:"D"};
   const inactive={drivers:[{id:"D",active:false}]} as unknown as FleetSnapshot;
   const active={drivers:[{id:"D",active:true}]} as unknown as FleetSnapshot;
   expect(loadAssignment({},[assigned],inactive,true).driverOK).toBe(false);
   expect(loadAssignment({},[assigned],active,true).driverOK).toBe(true);
   const legacy={drivers:[{id:"D",name:"Driver"}]} as FleetSnapshot;
   expect(loadAssignment({},[assigned],legacy,true).driverOK).toBe(true);
   expect(loadAssignment({},[assigned],snapshot,true).driverOK).toBe(false);
 });
 it("keeps legacy drafts without an invented cargo type",()=>{
   expect(kindOf(undefined)).toBeNull();expect(kindOf("freight")).toBe("freight");
 });
});
