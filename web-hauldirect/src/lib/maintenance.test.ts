import { describe, expect, it } from "vitest";
import { datePlusDays, nextAfterService, serviceStatus, validDate, equipmentEvents, summarizeEquipment, serviceBudget } from "./maintenance";

describe("HaulDirect maintenance due calculations", () => {
  const schedule = { active: true, nextDueDate: "2026-07-15", nextDueMiles: 105_000 };
  it("remains current before either warning threshold", () => {
    expect(serviceStatus(schedule, 100_000, "2026-06-01")).toBe("current");
  });
  it("warns on the earlier of mileage or calendar", () => {
    expect(serviceStatus(schedule, 104_500, "2026-06-01")).toBe("soon");
    expect(serviceStatus(schedule, 100_000, "2026-07-01")).toBe("soon");
  });
  it("marks due when either limit is reached", () => {
    expect(serviceStatus(schedule, 105_000, "2026-06-01")).toBe("due");
    expect(serviceStatus(schedule, 100_000, "2026-07-15")).toBe("due");
  });
  it("never claims current when an odometer is missing for a mileage schedule", () => {
    expect(serviceStatus(schedule, null, "2026-06-01")).toBe("unknown");
    expect(serviceStatus(schedule, null, "2026-07-15")).toBe("due");
  });
  it("supports date-only trailer service and archived schedules", () => {
    expect(serviceStatus({ ...schedule, nextDueMiles: null }, null, "2026-06-01")).toBe("current");
    expect(serviceStatus({ ...schedule, active: false }, 200_000, "2027-01-01")).toBe("archived");
  });
  it("validates actual calendar dates", () => {
    expect(validDate("2028-02-29")).toBe(true);
    expect(validDate("2026-02-29")).toBe(false);
    expect(validDate("2026-04-31")).toBe(false);
    expect(datePlusDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("recalculates recurring service using actual completion date and mileage", () => {
    expect(nextAfterService({ intervalDays: 90, intervalMiles: 5_000 }, "2026-01-01", 100_500))
      .toEqual({ nextDueDate: "2026-04-01", nextDueMiles: 105_500 });
    expect(() => nextAfterService({ intervalDays: null, intervalMiles: 5_000 }, "2026-01-01", null)).toThrow();
  });
});

import type { MaintenanceUnit, MaintenanceSchedule, MaintenanceRecord } from "./maintenance";

describe("HaulDirect equipment intelligence", () => {
  const today = "2026-12-30";
  const truck: MaintenanceUnit = { id:"truck1",kind:"truck",unitNumber:"01",specs:"Pickup",status:"available",odometerMiles:100_000,odometerUpdatedAt:"" };
  const trailer: MaintenanceUnit = { ...truck,id:"trailer1",kind:"trailer",odometerMiles:null };
  const schedule: MaintenanceSchedule = { id:"s1",unitId:truck.id,serviceName:"Oil",active:true,intervalMiles:5_000,intervalDays:null,nextDueMiles:104_000,nextDueDate:"",lastServiceDate:"",lastServiceMiles:null,priority:"normal",estimatedCostCents:35000 };
  it("never presents readiness with no equipment or with uncovered units",()=>{
    expect(summarizeEquipment([],[]).score).toBeNull();
    expect(summarizeEquipment([truck],[]).score).toBeNull();
    const events=equipmentEvents({units:[truck,trailer],schedules:[schedule]},today);
    expect(summarizeEquipment([truck,trailer],events).score).toBeNull();
  });
  it("uses actual elapsed service interval rather than a fixed visual percentage",()=>{
    const events=equipmentEvents({units:[truck],schedules:[schedule]},today);
    expect(events[0].progress).toBeCloseTo(.2);
    expect(events[0].milesRemaining).toBe(4000);
    expect(summarizeEquipment([truck],events).score).toBe(100);
  });
  it("treats missing mileage, explicit priority and out-of-service separately",()=>{
    const missing={...truck,odometerMiles:null};
    expect(summarizeEquipment([missing],equipmentEvents({units:[missing],schedules:[schedule]},today)).score).toBeNull();
    expect(equipmentEvents({units:[truck],schedules:[{...schedule,priority:"critical"}]},today)[0].status).toBe("soon");
    const unavailable={...truck,status:"maintenance" as const};
    expect(summarizeEquipment([unavailable],equipmentEvents({units:[unavailable],schedules:[schedule]},today)).score).toBe(0);
  });
  it("supports a date-only one-time event without inventing interval progress",()=>{
    const event={...schedule,unitId:trailer.id,intervalMiles:null,nextDueMiles:null,nextDueDate:"2027-01-05"};
    const rows=equipmentEvents({units:[trailer],schedules:[event]},today);
    expect(rows[0].status).toBe("soon");
    expect(rows[0].daysRemaining).toBe(6);
    expect(rows[0].progress).toBeNull();
  });
  it("keeps estimates distinct from recorded expenses and counts unpriced events",()=>{
    const rows=equipmentEvents({units:[truck],schedules:[schedule,{...schedule,id:"s2",estimatedCostCents:null}]},today);
    const record:MaintenanceRecord={id:"r1",unitId:truck.id,scheduleId:"",serviceName:"Repair",serviceDate:"2026-12-25",odometerMiles:99000,costCents:12000,provider:"",notes:"",createdAt:""};
    expect(serviceBudget([record,{...record,id:"old",serviceDate:"2026-10-01",costCents:5000}],rows,today)).toEqual({recorded:17000,recorded30:12000,estimated:35000,estimatedCount:1,unpriced:1});
  });
});
