import { describe, expect, it } from "vitest";
import { fleetDocumentReady } from "./fleet-documents";
import type { Phase, Signoff } from "./fleet";
const evidence=(phase:Phase):Signoff=>({signerName:"Customer",signedAt:"2026-12-30T10:00:00Z",signatureKey:"fleet/fixture/"+phase+"/sig.png",photos:[{id:"photo",key:"fleet/fixture/"+phase+"/photo.jpg",by:"fixture@example.invalid",at:"2026-12-30T09:00:00Z"}]});
const row={id:"fixture",status:"delivered" as const,pickup:evidence("pickup"),delivery:evidence("delivery")};
describe("self-dispatch signed document eligibility",()=>{
 it("requires completed shipment stages",()=>{
  expect(fleetDocumentReady(row,"pickup")).toBe(true);
  expect(fleetDocumentReady(row,"delivery")).toBe(true);
  expect(fleetDocumentReady({...row,status:"en_route"},"pickup")).toBe(false);
  expect(fleetDocumentReady({...row,status:"in_transit"},"delivery")).toBe(false);
 });
 it("rejects missing, foreign, duplicated or invalid sign-off evidence",()=>{
  for(const pickup of [{...row.pickup,photos:[]},{...row.pickup,signatureKey:"fleet/foreign/pickup/sig.png"},{...row.pickup,signedAt:"bad"},{...row.pickup,photos:[...row.pickup.photos,...row.pickup.photos]},{...row.pickup,photos:[{...row.pickup.photos[0],key:"fleet/foreign/pickup/photo.jpg"}]}]){
   expect(fleetDocumentReady({...row,pickup},"pickup")).toBe(false);
   expect(fleetDocumentReady({...row,pickup},"delivery")).toBe(false);
  }
 });
});
