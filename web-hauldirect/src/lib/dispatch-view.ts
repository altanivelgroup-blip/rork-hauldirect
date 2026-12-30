import type { FleetLoad, LoadStatus } from "@/lib/fleet";

export const DISPATCH_FILTERS = ["all", "active", "pickup_today", "in_transit", "delivery_today", "overdue", "delivered"] as const;
export type DispatchFilter = (typeof DISPATCH_FILTERS)[number];
type ScheduledLoad = Pick<FleetLoad, "status" | "pickupDate" | "deliveryDate">;

// Calendar dates belong to the operator's local day, not UTC midnight.
export function dispatchToday(date = new Date()): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
function isBefore(value: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value && value < today;
}
export function matchesDispatchFilter(load: ScheduledLoad, filter: DispatchFilter, today: string): boolean {
  const active = load.status !== "delivered";
  const awaitingPickup = load.status === "booked" || load.status === "en_route";
  switch (filter) {
    case "all": return true;
    case "active": return active;
    case "pickup_today": return awaitingPickup && load.pickupDate === today;
    case "in_transit": return load.status === "in_transit";
    case "delivery_today": return active && load.deliveryDate === today;
    case "overdue": return dispatchOverdueReason(load, today) !== null;
    case "delivered": return !active;
  }
}
export function dispatchCounts(loads: readonly ScheduledLoad[], today: string): Record<DispatchFilter, number> {
  return Object.fromEntries(DISPATCH_FILTERS.map((filter) => [filter, loads.filter((load) => matchesDispatchFilter(load, filter, today)).length])) as Record<DispatchFilter, number>;
}

export function dispatchOverdueReason(load: ScheduledLoad, today: string): "pickup" | "delivery" | "both" | null {
  if (load.status === "delivered") return null;
  const pickup = (load.status === "booked" || load.status === "en_route") && isBefore(load.pickupDate, today);
  const delivery = isBefore(load.deliveryDate, today);
  return pickup && delivery ? "both" : pickup ? "pickup" : delivery ? "delivery" : null;
}

const milestoneStatuses = ["booked", "en_route", "in_transit", "delivered"] as const;
export function dispatchMilestones(current: LoadStatus): { status: LoadStatus; phase: "complete" | "current" | "upcoming" }[] {
  const index = milestoneStatuses.indexOf(current);
  return milestoneStatuses.map((status, i) => ({ status, phase: i < index ? "complete" : i === index ? "current" : "upcoming" }));
}

type SearchableLoad = Pick<FleetLoad, "reference" | "originCity" | "originState" | "destCity" | "destState" | "vin" | "year" | "make" | "model" | "commodity">;
function normalizeSearch(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
export function matchesDispatchSearch(load: SearchableLoad, query: string): boolean {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const haystack = normalizeSearch([load.reference, load.originCity, load.originState, load.destCity, load.destState, load.vin, load.year, load.make, load.model, load.commodity].filter(Boolean).join(" "));
  return terms.every(term => haystack.includes(term));
}
