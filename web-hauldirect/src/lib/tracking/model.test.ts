import { describe, expect, it } from "vitest";
import { captureFix, GPS_LEASE_MS, leaseExpiresAt, statusOf, transportMoving } from "./model";
import type { TrackingRow } from "./model";
const now=1798670000000;
const fix={lat:36.1,lng:-115.1,timestampMs:now,speedMph:25};
const row={source:"fleet",id:"fixture",key:"fleet:fixture",reference:"FL-TEST",vehicle:"Freight",status:"in_transit",driver:"Driver",pickup:{street:"",city:"",state:"",zip:""},delivery:{street:"",city:"",state:"",zip:""},canShare:true,canMessage:true,sharing:true,fix,leaseExpiresAt:now+GPS_LEASE_MS} satisfies TrackingRow;
describe("live GPS lease and real motion",()=>{
  it("marks a fresh accepted fix live but an expired lease stale even with a fresh device clock",()=>{
    expect(statusOf(row,now)).toBe("moving");
    expect(statusOf({...row,fix:{...fix,speedMph:0}},now)).toBe("stopped");
    expect(statusOf({...row,fix:{...fix,speedMph:undefined}},now)).toBe("unknown");
    expect(statusOf({...row,leaseExpiresAt:now},now)).toBe("stale");
    expect(statusOf({...row,fix:undefined},now)).toBe("waiting");
    expect(statusOf({...row,sharing:false},now)).toBe("off");
    expect(leaseExpiresAt(undefined,now)).toBe(now+GPS_LEASE_MS);
  });
  it("rejects bogus or delayed coordinates and never invents motion",()=>{
    expect(captureFix(fix,now)).toEqual(fix);
    expect(captureFix({...fix,lat:91},now)).toBeUndefined();
    expect(captureFix({...fix,lat:0,lng:0},now)).toBeUndefined();
    expect(captureFix({...fix,timestampMs:now-120001},now)).toBeUndefined();
    expect(transportMoving({...row,status:"en_route"})).toBe(false);
    expect(transportMoving(row)).toBe(true);
  });
});
