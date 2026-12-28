import { describe, expect, it } from "vitest";
import { dispatchCounts, dispatchToday, matchesDispatchFilter, dispatchOverdueReason, dispatchMilestones, matchesDispatchSearch } from "@/lib/dispatch-view";
import type { FleetLoad } from "@/lib/fleet";
const today = "2026-12-28";
const row = (status: FleetLoad["status"], pickupDate = "", deliveryDate = "") => ({ status, pickupDate, deliveryDate });
describe("dispatch board filters", () => {
  it("counts actual records without requiring a fleet", () => {
    const loads = [
      row("booked", today, "2026-12-29"),
      row("en_route", "2026-12-27", today),
      row("in_transit", "2026-12-26", today),
      row("delivered", today, today),
      row("in_transit", "2026-12-20", "2026-12-27"),
    ];
    expect(dispatchCounts(loads, today)).toEqual({ all: 5, active: 4, pickup_today: 1, in_transit: 2, delivery_today: 2, overdue: 2, delivered: 1 });
    expect(dispatchCounts([], today)).toEqual({ all: 0, active: 0, pickup_today: 0, in_transit: 0, delivery_today: 0, overdue: 0, delivered: 0 });
  });
  it("does not treat an already completed pickup as overdue", () => {
    expect(matchesDispatchFilter(row("in_transit", "2026-12-20", today), "overdue", today)).toBe(false);
  });
  it("does not flag absent or invalid schedule dates", () => {
    expect(matchesDispatchFilter(row("booked", "", "2026-02-30"), "overdue", today)).toBe(false);
    expect(matchesDispatchFilter(row("en_route", "TBD", "2026-99-99"), "overdue", today)).toBe(false);
  });
  it("never marks delivered loads overdue or awaiting pickup", () => {
    expect(matchesDispatchFilter(row("delivered", today, "2026-12-27"), "overdue", today)).toBe(false);
    expect(matchesDispatchFilter(row("delivered", today, today), "pickup_today", today)).toBe(false);
  });
  it("uses the operator's local calendar day", () => {
    expect(dispatchToday(new Date(2026, 11, 28, 23, 55))).toBe(today);
  });
});

describe("dispatch command center", () => {
  it("explains real overdue schedules without calling completed pickups overdue", () => {
    expect(dispatchOverdueReason(row("booked", "2026-12-26", "2026-12-27"), today)).toBe("both");
    expect(dispatchOverdueReason(row("booked", "2026-12-26", today), today)).toBe("pickup");
    expect(dispatchOverdueReason(row("in_transit", "2026-12-26", "2026-12-27"), today)).toBe("delivery");
    expect(dispatchOverdueReason(row("delivered", "2026-12-26", "2026-12-27"), today)).toBeNull();
    expect(dispatchOverdueReason(row("booked", "", today), today)).toBeNull();
  });
  it("projects milestones from the stored status without inferring GPS progress", () => {
    expect(dispatchMilestones("booked").map(m => m.phase)).toEqual(["current", "upcoming", "upcoming", "upcoming"]);
    expect(dispatchMilestones("in_transit").map(m => m.phase)).toEqual(["complete", "complete", "current", "upcoming"]);
    expect(dispatchMilestones("delivered").map(m => m.phase)).toEqual(["complete", "complete", "complete", "current"]);
  });
  it("searches multiple real fields, including Spanish diacritics", () => {
    const sample = { reference: "HD-102", originCity: "San José", originState: "CA", destCity: "Las Vegas", destState: "NV", vin: "AB123", year: "2026", make: "Ford", model: "F-350", commodity: "Automóvil" };
    expect(matchesDispatchSearch(sample, "san jose NV")).toBe(true);
    expect(matchesDispatchSearch(sample, "automovil ford")).toBe(true);
    expect(matchesDispatchSearch(sample, "ab123")).toBe(true);
    expect(matchesDispatchSearch(sample, "  ")).toBe(true);
    expect(matchesDispatchSearch(sample, "phoenix")).toBe(false);
  });
});
