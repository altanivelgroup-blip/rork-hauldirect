import { describe, expect, it } from "vitest";
import { equipmentDetails } from "./equipment-profile";
describe("fleet unit details",()=>{
  it("preserves the legacy unit-only workflow",()=>expect(equipmentDetails({unitNumber:"01"},"truck")).toEqual({}));
  it("normalizes optional vehicle identifiers and preserves numeric input",()=>expect(equipmentDetails({vin:"1gc4ytey6rf123456",registrationState:"nv",mpgEmpty:"15.7",odometer:"101900"},"truck")).toEqual({vin:"1GC4YTEY6RF123456",registrationState:"NV",mpgEmpty:"15.7",odometer:"101900"}));
  it("does not accept truck-only fields on trailers",()=>expect(equipmentDetails({trailerType:"Open Car Hauler",carCapacity:"1",mpgEmpty:"12"},"trailer")).toEqual({trailerType:"Open Car Hauler",carCapacity:"1"}));
  it("allows clearing fields",()=>expect(equipmentDetails({notes:"",vin:""},"truck")).toEqual({vin:"",notes:""}));
  it.each([{vin:"short"},{year:"20"},{mpgEmpty:"-1"},{odometer:"1.5"},{inspectionExpiration:"2027-02-30"},{registrationState:"Nevada"}])("rejects invalid values %j",(body)=>expect(()=>equipmentDetails(body,"truck")).toThrow());
});
