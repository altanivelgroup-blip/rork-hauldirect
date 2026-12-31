import { describe,it,expect } from "vitest";
import { driverAssignments, nextDriverPickup, visibleDriverAssignments } from "./driver-assignments";
import type { FleetLoad,FleetSnapshot } from "./fleet";
import type { AssignedView } from "./haul";

const driverId="driver-a";
const fleetLoad=(overrides:Partial<FleetLoad>={}):FleetLoad=>({id:"same",reference:"FL-1",driverId,commodity:"CARGO BOX",pickupDate:"2026-12-31",status:"booked",...overrides} as FleetLoad);
const request=(overrides:Partial<AssignedView>={}):AssignedView=>({id:"same",reference:"REQ-1",vehicle:"Auto",pickupDate:"2027-01-01",jobStatus:"confirmed",...overrides} as AssignedView);
const snapshot=(loads:FleetLoad[],role:"owner"|"driver"="driver",id=driverId):FleetSnapshot=>({me:{role,driverId:id,name:"Test"},loads} as FleetSnapshot);

describe("driver assignment sources",()=>{
  it("shows a fleet freight shipment even when the request board is empty",()=>{
    const rows=driverAssignments([],snapshot([fleetLoad()]),driverId);
    expect(rows.map(r=>r.vehicle)).toEqual(["CARGO BOX"]);
    expect(nextDriverPickup(rows)?.key).toBe("fleet:same");
  });
  it("preserves source-qualified records and sorts dates",()=>{
    const rows=driverAssignments([request()],snapshot([fleetLoad()]),driverId);
    expect(rows.map(r=>r.key)).toEqual(["fleet:same","request:same"]);
  });
  it("never shows a different driver's fleet assignments",()=>{
    const rows=driverAssignments([],snapshot([fleetLoad({driverId:"other"})]),driverId);
    expect(rows).toEqual([]);
  });
  it("rejects owner and mismatched driver snapshots",()=>{
    expect(driverAssignments([],snapshot([fleetLoad()],"owner"),driverId)).toEqual([]);
    expect(driverAssignments([],snapshot([fleetLoad()],"driver","other"),driverId)).toEqual([]);
  });
  it("includes overdue pickup but not in-transit, delivered or cancelled records",()=>{
    const rows=driverAssignments([request({jobStatus:"cancelled"})],snapshot([fleetLoad({id:"old",pickupDate:"2020-01-01"}),fleetLoad({id:"done",status:"delivered"}),fleetLoad({id:"moving",status:"in_transit"})]),driverId);
    expect(nextDriverPickup(rows)?.key).toBe("fleet:old");
    expect(visibleDriverAssignments(rows,false).map(r=>r.key)).toEqual(["fleet:old","fleet:moving"]);
    expect(visibleDriverAssignments(rows,true).map(r=>r.key)).toEqual(["fleet:done"]);
  });
});
