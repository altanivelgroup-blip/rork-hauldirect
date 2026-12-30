import { nextAfterService, validDate } from "@/lib/maintenance";
import type { MaintenanceRecord, MaintenanceSchedule, MaintenanceSnapshot, MaintenanceUnit } from "@/lib/maintenance";
import { readJson } from "@/server/api-input";
import { DispatchError, dispatchResponse } from "@/server/dispatch";
import { serviceAccount } from "@/server/firebase";
import { authorizeOperator, noStoreJson } from "@/server/operator-auth";
import { flag, fsList, str, withTx } from "@/server/store";
import type { FieldValue, FsDoc, Tx } from "@/server/store";

// Only HaulDirect's existing fleetUnits are read; maintenance writes never modify fleetUnits,
// shipments, driver profiles, authentication, Firestore rules, or dispatch availability.
export const MAINTENANCE_COLLECTIONS = {
  equipment: "maintenanceEquipment",
  schedules: "maintenanceSchedules",
  records: "maintenanceRecords",
} as const;
const UNITS = "fleetUnits";
type Account = NonNullable<ReturnType<typeof serviceAccount>>;
const MAX_MILES = 20_000_000;
const MAX_COST_CENTS = 100_000_000;
const HISTORY_LIMIT = 1000;

function invalid(message: string): never { throw new DispatchError(message, "invalid", 422); }
function missingUnit(): never { throw new DispatchError("That equipment is no longer in your fleet.", "not_found", 404); }
function conflict(message: string): never { throw new DispatchError(message, "conflict", 409); }

function id(value: unknown, message: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(value)) invalid(message);
  return value;
}
function txt(value: unknown, max: number, required = false): string {
  const result = typeof value === "string" ? value.trim() : "";
  if ((required && !result) || result.length > max) invalid(required ? "Enter a valid service name." : "A text field is too long.");
  return result;
}
function integer(value: unknown, min: number, max: number, message: string): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) invalid(message);
  return value;
}
function date(value: unknown, required = false): string {
  if (!required && (value === "" || value === null || value === undefined)) return "";
  if (!validDate(value)) invalid("Choose a valid date.");
  return value;
}
function nullableNumber(doc: FsDoc | null, key: string): number | null {
  const value = doc?.fields[key];
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
function scheduleOf(doc: FsDoc): MaintenanceSchedule {
  return {
    id: doc.id, unitId: str(doc, "unitId"), serviceName: str(doc, "serviceName"),
    intervalMiles: nullableNumber(doc, "intervalMiles"), intervalDays: nullableNumber(doc, "intervalDays"),
    nextDueMiles: nullableNumber(doc, "nextDueMiles"), nextDueDate: str(doc, "nextDueDate"),
    lastServiceDate: str(doc, "lastServiceDate"), lastServiceMiles: nullableNumber(doc, "lastServiceMiles"),
    active: flag(doc, "active"),
  };
}
function recordOf(doc: FsDoc): MaintenanceRecord {
  return {
    id: doc.id, unitId: str(doc, "unitId"), scheduleId: str(doc, "scheduleId"),
    serviceName: str(doc, "serviceName"), serviceDate: str(doc, "serviceDate"),
    odometerMiles: nullableNumber(doc, "odometerMiles"), costCents: nullableNumber(doc, "costCents"),
    provider: str(doc, "provider"), notes: str(doc, "notes"), createdAt: str(doc, "createdAt"),
  };
}

export async function maintenanceSnapshot(account: Account): Promise<MaintenanceSnapshot> {
  const [equipment, readings, schedules, records] = await Promise.all([
    fsList(account, UNITS, 201),
    fsList(account, MAINTENANCE_COLLECTIONS.equipment, 201),
    fsList(account, MAINTENANCE_COLLECTIONS.schedules, 1001),
    fsList(account, MAINTENANCE_COLLECTIONS.records, HISTORY_LIMIT + 1),
  ]);
  if (equipment.length > 200 || readings.length > 200 || schedules.length > 1000) {
    throw new DispatchError("This fleet exceeds the maintenance dashboard's current capacity.", "capacity", 409);
  }
  const readingsById = new Map(readings.map(doc => [doc.id, doc]));
  const units: MaintenanceUnit[] = equipment.map(doc => {
    const reading = readingsById.get(doc.id) ?? null;
    return {
      id: doc.id, kind: str(doc, "kind") === "trailer" ? "trailer" : "truck",
      unitNumber: str(doc, "unitNumber"), specs: str(doc, "specs"),
      status: str(doc, "status") === "maintenance" ? "maintenance" : "available",
      odometerMiles: nullableNumber(reading, "odometerMiles"), odometerUpdatedAt: str(reading, "updatedAt"),
    };
  }).sort((a, b) => a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true }));
  return {
    units,
    schedules: schedules.map(scheduleOf).sort((a, b) => a.serviceName.localeCompare(b.serviceName)),
    records: records.map(recordOf).sort((a, b) => b.serviceDate.localeCompare(a.serviceDate) || b.createdAt.localeCompare(a.createdAt)).slice(0, HISTORY_LIMIT),
    historyLimited: records.length > HISTORY_LIMIT,
  };
}

async function checkedUnit(tx: Tx, unitId: string) {
  const unit = await tx.get(UNITS, unitId);
  if (!unit || !["truck", "trailer"].includes(str(unit, "kind"))) missingUnit();
  return unit;
}
function stageReading(tx: Tx, unitId: string, prior: FsDoc | null, miles: number, email: string, now: string) {
  const fields = { unitId, odometerMiles: miles, updatedBy: email, updatedAt: now };
  if (prior) tx.patch(MAINTENANCE_COLLECTIONS.equipment, unitId, fields, prior.updateTime);
  else tx.create(MAINTENANCE_COLLECTIONS.equipment, unitId, fields);
}

export async function maintenanceAction(account: Account, email: string, body: Record<string, unknown>): Promise<void> {
  const unitId = id(body.unitId, "Choose a truck or trailer.");
  const now = new Date().toISOString();
  switch (body.action) {
    case "setOdometer": {
      const miles = integer(body.odometerMiles, 0, MAX_MILES, "Enter a valid whole-mile odometer reading.");
      if (miles === null) invalid("Enter an odometer reading.");
      await withTx(account, async tx => {
        await checkedUnit(tx, unitId);
        const prior = await tx.get(MAINTENANCE_COLLECTIONS.equipment, unitId);
        const previous = nullableNumber(prior, "odometerMiles");
        if (previous !== null && miles < previous) conflict("The reading cannot be lower than the current odometer.");
        stageReading(tx, unitId, prior, miles, email, now);
      });
      return;
    }
    case "saveSchedule": {
      const scheduleId = id(body.scheduleId, "Missing service schedule identifier.");
      const serviceName = txt(body.serviceName, 100, true);
      const intervalMiles = integer(body.intervalMiles, 1, 500_000, "Enter a valid mileage interval.");
      const intervalDays = integer(body.intervalDays, 1, 3650, "Enter a valid day interval.");
      const nextDueMiles = integer(body.nextDueMiles, 0, MAX_MILES, "Enter a valid next-service mileage.");
      const nextDueDate = date(body.nextDueDate);
      if (intervalMiles === null && intervalDays === null) invalid("Choose at least one service interval.");
      if ((intervalMiles === null) !== (nextDueMiles === null)) invalid("Enter both the mileage interval and next service mileage, or leave both blank.");
      if ((intervalDays === null) !== !nextDueDate) invalid("Enter both the day interval and next service date, or leave both blank.");
      await withTx(account, async tx => {
        await checkedUnit(tx, unitId);
        const prior = await tx.get(MAINTENANCE_COLLECTIONS.schedules, scheduleId);
        if (prior && (str(prior, "unitId") !== unitId || !flag(prior, "active"))) conflict("That schedule is no longer available for editing.");
        const fields: Record<string, FieldValue> = { unitId, serviceName, intervalMiles, intervalDays, nextDueMiles, nextDueDate, active: true, updatedAt: now, updatedBy: email };
        if (prior) tx.patch(MAINTENANCE_COLLECTIONS.schedules, scheduleId, fields, prior.updateTime);
        else tx.create(MAINTENANCE_COLLECTIONS.schedules, scheduleId, { ...fields, lastServiceDate: "", lastServiceMiles: null, createdAt: now, createdBy: email });
      });
      return;
    }
    case "archiveSchedule": {
      const scheduleId = id(body.scheduleId, "Choose a service schedule.");
      await withTx(account, async tx => {
        await checkedUnit(tx, unitId);
        const prior = await tx.get(MAINTENANCE_COLLECTIONS.schedules, scheduleId);
        if (!prior || str(prior, "unitId") !== unitId) conflict("That schedule no longer exists.");
        if (flag(prior, "active")) tx.patch(MAINTENANCE_COLLECTIONS.schedules, scheduleId, { active: false, archivedAt: now, archivedBy: email }, prior.updateTime);
      });
      return;
    }
    case "recordService": {
      const recordId = id(body.recordId, "Missing service record identifier.");
      const scheduleId = body.scheduleId ? id(body.scheduleId, "Choose a valid service schedule.") : "";
      const serviceDate = date(body.serviceDate, true);
      if (serviceDate > now.slice(0, 10)) invalid("Completed service cannot be dated in the future.");
      const miles = integer(body.odometerMiles, 0, MAX_MILES, "Enter a valid whole-mile service odometer.");
      const costCents = integer(body.costCents, 0, MAX_COST_CENTS, "Enter a valid service cost.");
      const provider = txt(body.provider, 120);
      const notes = txt(body.notes, 1500);
      await withTx(account, async tx => {
        await checkedUnit(tx, unitId);
        const priorRecord = await tx.get(MAINTENANCE_COLLECTIONS.records, recordId);
        if (priorRecord) {
          if (str(priorRecord, "unitId") !== unitId || str(priorRecord, "scheduleId") !== scheduleId || str(priorRecord, "serviceDate") !== serviceDate) conflict("This service record identifier is already in use.");
          return; // Idempotent retry after a lost response.
        }
        const priorReading = await tx.get(MAINTENANCE_COLLECTIONS.equipment, unitId);
        const scheduleDoc = scheduleId ? await tx.get(MAINTENANCE_COLLECTIONS.schedules, scheduleId) : null;
        if (scheduleId && (!scheduleDoc || str(scheduleDoc, "unitId") !== unitId || !flag(scheduleDoc, "active"))) conflict("That service schedule is no longer active.");
        const schedule = scheduleDoc ? scheduleOf(scheduleDoc) : null;
        if (schedule?.lastServiceDate && serviceDate < schedule.lastServiceDate) invalid("Log older service as an unscheduled record so the current schedule is not moved backward.");
        if (schedule?.lastServiceMiles !== null && schedule?.lastServiceMiles !== undefined && miles !== null && miles < schedule.lastServiceMiles) invalid("The service odometer is below the last recorded service.");
        if (schedule?.intervalMiles !== null && schedule?.intervalMiles !== undefined && miles === null) invalid("Enter the service odometer for a mileage-based schedule.");
        const name = schedule ? schedule.serviceName : txt(body.serviceName, 100, true);
        // The history record and repeating schedule advance commit in the same transaction.
        tx.create(MAINTENANCE_COLLECTIONS.records, recordId, {
          unitId, scheduleId, serviceName: name, serviceDate, odometerMiles: miles, costCents,
          provider, notes, createdAt: now, createdBy: email,
        });
        if (scheduleDoc && schedule) {
          const next = nextAfterService(schedule, serviceDate, miles);
          tx.patch(MAINTENANCE_COLLECTIONS.schedules, scheduleId, {
            ...next, lastServiceDate: serviceDate, lastServiceMiles: miles, updatedAt: now, updatedBy: email,
          }, scheduleDoc.updateTime);
        }
        const previous = nullableNumber(priorReading, "odometerMiles");
        if (miles !== null && (previous === null || miles > previous)) stageReading(tx, unitId, priorReading, miles, email, now);
      });
      return;
    }
    default: invalid("Unknown maintenance action.");
  }
}

export async function handleMaintenance(request: Request): Promise<Response> {
  try {
    const auth = await authorizeOperator(request);
    if (!auth.ok) return auth.response;
    const account = serviceAccount();
    if (!account) return noStoreJson({ error: "HaulDirect maintenance isn't connected yet.", code: "demo" }, 409);
    if (request.method === "POST") await maintenanceAction(account, auth.operator.email, await readJson(request));
    else if (request.method !== "GET") return noStoreJson({ error: "Method not allowed." }, 405);
    return noStoreJson(await maintenanceSnapshot(account));
  } catch (error) { return dispatchResponse(error); }
}
