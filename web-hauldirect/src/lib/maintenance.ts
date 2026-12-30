// HaulDirect-only equipment maintenance. No default manufacturer intervals are assumed.
export const MILEAGE_WARNING = 500;
export const DAYS_WARNING = 14;
export type MaintenancePriority = "normal" | "high" | "critical";
export type MaintenanceStatus = "due" | "soon" | "current" | "unknown" | "archived";

export type MaintenanceUnit = {
  id: string;
  kind: "truck" | "trailer";
  unitNumber: string;
  specs: string;
  status: "available" | "maintenance";
  odometerMiles: number | null;
  odometerUpdatedAt: string;
  year?: string;
  make?: string;
  model?: string;
  details?: string;
  fuelType?: string;
  mpgEmpty?: number | null;
  mpgLoaded?: number | null;
  mpgTowing?: number | null;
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
  priority?: MaintenancePriority;
  estimatedCostCents?: number | null;
  notes?: string;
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
export type MaintenanceEvidence = { id: string; unitId: string; target: "schedule" | "record"; targetId: string; name: string; contentType: string; createdAt: string };
export type MaintenanceSnapshot = {
  units: MaintenanceUnit[];
  schedules: MaintenanceSchedule[];
  records: MaintenanceRecord[];
  historyLimited: boolean;
  evidence?: MaintenanceEvidence[];
  evidenceLimited?: boolean;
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

// Equipment intelligence is derived only from real, configured service reminders.
// It is not a roadworthiness score or a compliance certification.
export type MaintenanceEvent = { unit: MaintenanceUnit; schedule: MaintenanceSchedule; status: MaintenanceStatus; daysRemaining: number | null; milesRemaining: number | null; progress: number | null };
const DAY = 86_400_000;
function clamp(n: number) { return Math.max(0, Math.min(1, n)); }
export function equipmentEvents(snapshot: Pick<MaintenanceSnapshot, "units"|"schedules">, today: string): MaintenanceEvent[] {
  const byId = new Map(snapshot.units.map(u=>[u.id,u]));
  const events: MaintenanceEvent[] = [];
  for(const schedule of snapshot.schedules) {
    const unit=byId.get(schedule.unitId);
    if(!unit || !schedule.active) continue;
    const daysRemaining=validDate(schedule.nextDueDate)&&validDate(today) ? Math.round((Date.parse(schedule.nextDueDate)-Date.parse(today))/DAY) : null;
    const milesRemaining=schedule.nextDueMiles!==null&&unit.odometerMiles!==null ? schedule.nextDueMiles-unit.odometerMiles : null;
    const values:number[]=[];
    if(daysRemaining!==null&&schedule.intervalDays&&schedule.intervalDays>0)values.push(clamp(1-daysRemaining/schedule.intervalDays));
    if(milesRemaining!==null&&schedule.intervalMiles&&schedule.intervalMiles>0)values.push(clamp(1-milesRemaining/schedule.intervalMiles));
    let status=serviceStatus(schedule,unit.odometerMiles,today);
    // User-set high/critical priorities are watch items, not automatically out of service.
    if(status==="current"&&(schedule.priority==="high"||schedule.priority==="critical"))status="soon";
    events.push({unit,schedule,status,daysRemaining,milesRemaining,progress:values.length?Math.max(...values):null});
  }
  const severity:Record<MaintenanceStatus,number>={due:0,soon:1,unknown:2,current:3,archived:4};
  const priority=(e:MaintenanceEvent)=>e.schedule.priority==="critical"?0:e.schedule.priority==="high"?1:2;
  return events.sort((a,b)=>severity[a.status]-severity[b.status]||priority(a)-priority(b)||
    (a.daysRemaining??Infinity)-(b.daysRemaining??Infinity)||
    (a.milesRemaining??Infinity)-(b.milesRemaining??Infinity)||a.schedule.serviceName.localeCompare(b.schedule.serviceName));
}
export function summarizeEquipment(units: MaintenanceUnit[], events: MaintenanceEvent[]) {
  const ids=new Set(units.map(u=>u.id)), relevant=events.filter(e=>ids.has(e.unit.id));
  const counts={current:0,soon:0,due:0,unknown:0};
  for(const event of relevant)if(event.status!=="archived")counts[event.status]++;
  const assessed=units.filter(u=>relevant.some(e=>e.unit.id===u.id)&&!relevant.some(e=>e.unit.id===u.id&&(e.status==="unknown"||(e.schedule.nextDueMiles!==null&&u.odometerMiles===null)))).length;
  const outOfService=units.filter(u=>u.status==="maintenance").length;
  const score=units.length>0&&assessed===units.length&&relevant.length>0
    ? Math.round((counts.current+counts.soon*0.55)/relevant.length*100*(units.length-outOfService)/units.length) : null;
  return {counts,assessed,total:units.length,outOfService,score};
}
export function serviceBudget(records: MaintenanceRecord[], events: MaintenanceEvent[], today: string) {
  const start=validDate(today)?new Date(Date.parse(today)-29*DAY).toISOString().slice(0,10):"";
  const recorded=records.reduce((sum,r)=>sum+(r.costCents??0),0);
  const recorded30=records.filter(r=>r.serviceDate>=start&&r.serviceDate<=today).reduce((sum,r)=>sum+(r.costCents??0),0);
  const estimated=events.filter(e=>e.schedule.estimatedCostCents!==null&&e.schedule.estimatedCostCents!==undefined);
  return {recorded,recorded30,estimated:estimated.reduce((sum,e)=>sum+(e.schedule.estimatedCostCents??0),0),estimatedCount:estimated.length,unpriced:events.length-estimated.length};
}
