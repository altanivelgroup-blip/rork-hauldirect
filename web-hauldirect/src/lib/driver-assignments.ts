import type { FleetLoad, FleetSnapshot } from "@/lib/fleet";
import type { AssignedView } from "@/lib/haul";

export type DriverAssignment =
  | { source: "request"; key: string; pickupDate: string; vehicle: string; status: string; job: AssignedView }
  | { source: "fleet"; key: string; pickupDate: string; vehicle: string; status: string; job: FleetLoad };

// Source-qualified IDs preserve both operational collections without duplicating or migrating records.
export function driverAssignments(requests: AssignedView[], fleet: FleetSnapshot | undefined, driverId: string): DriverAssignment[] {
  const rows: DriverAssignment[] = requests.map(job => ({
    source: "request", key: "request:" + job.id, pickupDate: job.pickupDate, vehicle: job.vehicle, status: job.jobStatus, job,
  }));
  if (driverId && fleet?.me.role === "driver" && fleet.me.driverId === driverId) {
    for (const job of fleet.loads) {
      if (job.driverId !== driverId) continue;
      rows.push({ source: "fleet", key: "fleet:" + job.id, pickupDate: job.pickupDate, vehicle: [job.year, job.make, job.model].filter(Boolean).join(" ") || job.commodity || job.reference, status: job.status, job });
    }
  }
  return rows.sort((a, b) => a.pickupDate.localeCompare(b.pickupDate) || a.key.localeCompare(b.key));
}

export function nextDriverPickup(rows: DriverAssignment[]): DriverAssignment | undefined {
  // Overdue pickups still need attention; already picked up and delivered loads do not.
  return rows.find(row => row.source === "fleet" ? row.status === "booked" || row.status === "en_route" : row.status === "confirmed");
}

export function visibleDriverAssignments(rows: DriverAssignment[], done: boolean): DriverAssignment[] {
  return rows.filter(row => done ? row.status === "delivered" : row.status !== "delivered" && row.status !== "cancelled");
}
