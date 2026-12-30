// HaulDirect-only equipment maintenance. No default manufacturer intervals are assumed.
export const MILEAGE_WARNING = 500;
export const DAYS_WARNING = 14;
export type MaintenanceStatus = "due" | "soon" | "current" | "unknown" | "archived";

export type MaintenanceUnit = {
  id: string;
  kind: "truck" | "trailer";
  unitNumber: string;
  specs: string;
  status: "available" | "maintenance";
  odometerMiles: number | null;
  odometerUpdatedAt: string;
};
export type MaintenanceSchedule = {
  id: string;
  unitId: string;
  serviceName: string;
  intervalMiles: number | null;
  intervalDays: number | null;
  nextDueMiles: number | null;
  nextDueDate: string;
  lastServiceDate: string;
  lastServiceMiles: number | null;
  active: boolean;
};
export type MaintenanceRecord = {
  id: string;
  unitId: string;
  scheduleId: string;
  serviceName: string;
  serviceDate: string;
  odometerMiles: number | null;
  costCents: number | null;
  provider: string;
  notes: string;
  createdAt: string;
};
export type MaintenanceSnapshot = {
  units: MaintenanceUnit[];
  schedules: MaintenanceSchedule[];
  records: MaintenanceRecord[];
  historyLimited: boolean;
};

export function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const stamp = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value;
}

export function datePlusDays(date: string, days: number): string {
  if (!validDate(date) || !Number.isSafeInteger(days) || days < 0) throw new Error("Invalid service date or interval.");
  return new Date(Date.parse(date + "T00:00:00Z") + days * 86_400_000).toISOString().slice(0, 10);
}

export function serviceStatus(
  schedule: Pick<MaintenanceSchedule, "active" | "nextDueDate" | "nextDueMiles">,
  mileage: number | null,
  today: string,
): MaintenanceStatus {
  if (!schedule.active) return "archived";
  const hasDate = validDate(schedule.nextDueDate) && validDate(today);
  const hasMileage = schedule.nextDueMiles !== null && Number.isFinite(schedule.nextDueMiles);
  const days = hasDate ? (Date.parse(schedule.nextDueDate) - Date.parse(today)) / 86_400_000 : null;
  const miles = hasMileage && mileage !== null ? schedule.nextDueMiles! - mileage : null;
  if ((days !== null && days <= 0) || (miles !== null && miles <= 0)) return "due";
  if ((days !== null && days <= DAYS_WARNING) || (miles !== null && miles <= MILEAGE_WARNING)) return "soon";
  if ((hasMileage && mileage === null) || (!hasDate && !hasMileage)) return "unknown";
  return "current";
}

export function nextAfterService(
  schedule: Pick<MaintenanceSchedule, "intervalDays" | "intervalMiles">,
  date: string,
  mileage: number | null,
): Pick<MaintenanceSchedule, "nextDueDate" | "nextDueMiles"> {
  if (!validDate(date)) throw new Error("Enter a valid service date.");
  if (schedule.intervalMiles !== null && mileage === null) throw new Error("An odometer reading is required for mileage-based service.");
  return {
    nextDueDate: schedule.intervalDays === null ? "" : datePlusDays(date, schedule.intervalDays),
    nextDueMiles: schedule.intervalMiles === null ? null : mileage! + schedule.intervalMiles,
  };
}

export function localDate(date = new Date()): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}
