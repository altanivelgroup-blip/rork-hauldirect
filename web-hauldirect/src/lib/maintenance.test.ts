import { describe, expect, it } from "vitest";
import { datePlusDays, nextAfterService, serviceStatus, validDate } from "./maintenance";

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
