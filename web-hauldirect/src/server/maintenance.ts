import { nextAfterService, validDate } from "@/lib/maintenance";
import type { MaintenanceEvidence, MaintenancePriority, MaintenanceRecord, MaintenanceSchedule, MaintenanceSnapshot, MaintenanceUnit } from "@/lib/maintenance";
import { readJson } from "@/server/api-input";
import { DispatchError, dispatchResponse } from "@/server/dispatch";
import { serviceAccount } from "@/server/firebase";
import { authorizeOperator, noStoreJson } from "@/server/operator-auth";
import { deletePrefix, flag, fsCreate, fsGet, fsList, getFile, putFile, str, withTx } from "@/server/store";
import type { FieldValue, FsDoc, Tx } from "@/server/store";

// HaulDirect maintenance reads existing fleetUnits, and can register new equipment atomically.
// Other maintenance writes do not modify fleetUnits, shipments, drivers, auth or rules.
export const MAINTENANCE_COLLECTIONS = {
  equipment: "maintenanceEquipment",
  schedules: "maintenanceSchedules",
  records: "maintenanceRecords",
  evidence: "maintenanceEvidence",
} as const;
const UNITS = "fleetUnits";
type Account = NonNullable<ReturnType<typeof serviceAccount>>;
const MAX_MILES = 20_000_000;
const MAX_COST_CENTS = 100_000_000;
const HISTORY_LIMIT = 1000;
const EVIDENCE_LIMIT = 1000;
const MAX_EVIDENCE_BYTES = 4_000_000;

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
function mpg(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 100) invalid("Enter a valid MPG (greater than zero and at most 100).");
  return Math.round(value * 100) / 100;
}
function readMpg(doc: FsDoc | null, key: string): number | null {
  const v = doc?.fields[key]; return typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 100 ? v : null;
}
function priority(value: unknown): MaintenancePriority {
  return value === "critical" || value === "high" ? value : "normal";
}
function equipmentProfile(body: Record<string, unknown>) {
  const year = txt(body.year, 4);
  if (year && (!/^\d{4}$/.test(year) || Number(year) < 1900 || Number(year) > new Date().getFullYear() + 2)) invalid("Enter a valid equipment year.");
  return { year, make: txt(body.make, 60), model: txt(body.model, 80), details: txt(body.details, 240), fuelType: txt(body.fuelType, 30), mpgEmpty: mpg(body.mpgEmpty), mpgLoaded: mpg(body.mpgLoaded), mpgTowing: mpg(body.mpgTowing) };
}
function scheduleOf(doc: FsDoc): MaintenanceSchedule {
  return {
    id: doc.id, unitId: str(doc, "unitId"), serviceName: str(doc, "serviceName"),
    intervalMiles: nullableNumber(doc, "intervalMiles"), intervalDays: nullableNumber(doc, "intervalDays"),
    nextDueMiles: nullableNumber(doc, "nextDueMiles"), nextDueDate: str(doc, "nextDueDate"),
    lastServiceDate: str(doc, "lastServiceDate"), lastServiceMiles: nullableNumber(doc, "lastServiceMiles"),
    active: flag(doc, "active"), priority: priority(str(doc, "priority")), estimatedCostCents: nullableNumber(doc, "estimatedCostCents"), notes: str(doc, "notes"),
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

function evidenceOf(doc: FsDoc): MaintenanceEvidence {
  return {id:doc.id,unitId:str(doc,"unitId"),target:str(doc,"target")==="record"?"record":"schedule",targetId:str(doc,"targetId"),name:str(doc,"name"),contentType:str(doc,"contentType"),createdAt:str(doc,"createdAt")};
}
export async function maintenanceSnapshot(account: Account): Promise<MaintenanceSnapshot> {
  const [equipment, readings, schedules, records, evidence] = await Promise.all([
    fsList(account, UNITS, 201),
    fsList(account, MAINTENANCE_COLLECTIONS.equipment, 201),
    fsList(account, MAINTENANCE_COLLECTIONS.schedules, 1001),
    fsList(account, MAINTENANCE_COLLECTIONS.records, HISTORY_LIMIT + 1),
    fsList(account, MAINTENANCE_COLLECTIONS.evidence, EVIDENCE_LIMIT + 1),
  ]);
  if (equipment.length > 200 || readings.length > 200 || schedules.length > 1000) {
    throw new DispatchError("This fleet exceeds the maintenance dashboard's current capacity.", "capacity", 409);
  }
  const readingsById = new Map(readings.map(doc => [doc.id, doc]));
  const units: MaintenanceUnit[] = equipment.map((doc): MaintenanceUnit => {
    const reading = readingsById.get(doc.id) ?? null;
    return {
      id: doc.id, kind: str(doc, "kind") === "trailer" ? "trailer" : "truck",
      unitNumber: str(doc, "unitNumber"), specs: str(doc, "specs"),
      status: str(doc, "status") === "maintenance" ? "maintenance" : "available",
      odometerMiles: nullableNumber(reading, "odometerMiles"), odometerUpdatedAt: str(reading, "updatedAt"),
      year: str(reading,"year"), make: str(reading,"make"), model: str(reading,"model"), details: str(reading,"details"), fuelType: str(reading,"fuelType"),
      mpgEmpty: readMpg(reading,"mpgEmpty"), mpgLoaded: readMpg(reading,"mpgLoaded"), mpgTowing: readMpg(reading,"mpgTowing"),
    };
  }).sort((a, b) => a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true }));
  return {
    units,
    schedules: schedules.map(scheduleOf).sort((a, b) => a.serviceName.localeCompare(b.serviceName)),
    records: records.map(recordOf).sort((a, b) => b.serviceDate.localeCompare(a.serviceDate) || b.createdAt.localeCompare(a.createdAt)).slice(0, HISTORY_LIMIT),
    historyLimited: records.length > HISTORY_LIMIT,
    evidence: evidence.map(evidenceOf).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,EVIDENCE_LIMIT),
    evidenceLimited: evidence.length > EVIDENCE_LIMIT,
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
    case "registerEquipment": {
      if(body.kind!=="truck"&&body.kind!=="trailer")invalid("Choose a truck or trailer.");
      const kind=body.kind as "truck"|"trailer", unitNumber=txt(body.unitNumber,20);
      if(!unitNumber)invalid("Enter a unit number.");
      const profile=equipmentProfile(body);
      const miles=integer(body.odometerMiles,0,MAX_MILES,"Enter a valid whole-mile odometer reading.");
      if(!profile.make||!profile.model)invalid("Enter the make and model of the equipment.");
      const roster=await fsList(account,UNITS,201);
      if(roster.some(u=>u.id!==unitId&&str(u,"kind")===kind&&str(u,"unitNumber").toLowerCase()===unitNumber.toLowerCase()))conflict("That unit number is already on your roster. Select the existing equipment.");
      await withTx(account,async tx=>{
        const prior=await tx.get(UNITS,unitId);
        const reading=await tx.get(MAINTENANCE_COLLECTIONS.equipment,unitId);
        if(prior) {
          if(str(prior,"kind")!==kind||str(prior,"unitNumber")!==unitNumber||str(prior,"registeredFrom")!=="maintenance"||str(prior,"createdBy")!==email)conflict("An equipment registration already uses that identifier.");
          if(reading)return; // previous retry succeeded atomically
          conflict("That equipment already exists. Open its profile.");
        }
        if(reading)conflict("That equipment profile identifier is already in use.");
        if(roster.length>=200)conflict("This fleet already has 200 equipment units.");
        const specs=[profile.year,profile.make,profile.model,profile.details].filter(Boolean).join(" ").slice(0,120);
        tx.create(UNITS,unitId,{kind,unitNumber,specs,status:"available",driverId:"",testRun:"",createdAt:now,createdBy:email,registeredFrom:"maintenance"});
        tx.create(MAINTENANCE_COLLECTIONS.equipment,unitId,{unitId,...profile,odometerMiles:miles,updatedAt:now,updatedBy:email});
      });
      return;
    }
    case "saveEquipmentProfile": {
      const profile=equipmentProfile(body), miles=integer(body.odometerMiles,0,MAX_MILES,"Enter a valid whole-mile odometer reading.");
      await withTx(account,async tx=>{
        await checkedUnit(tx,unitId);
        const prior=await tx.get(MAINTENANCE_COLLECTIONS.equipment,unitId);
        const previous=nullableNumber(prior,"odometerMiles");
        if(miles!==null&&previous!==null&&miles<previous)conflict("The reading cannot be lower than the current odometer.");
        const fields={unitId,...profile,odometerMiles:miles??previous,updatedAt:now,updatedBy:email};
        if(prior)tx.patch(MAINTENANCE_COLLECTIONS.equipment,unitId,fields,prior.updateTime);
        else tx.create(MAINTENANCE_COLLECTIONS.equipment,unitId,fields);
      });
      return;
    }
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
      if (nextDueMiles === null && !nextDueDate) invalid("Choose at least one due date or odometer reading.");
      if (intervalMiles !== null && nextDueMiles === null) invalid("Enter the next service mileage for a repeating mileage schedule.");
      if (intervalDays !== null && !nextDueDate) invalid("Enter the next service date for a repeating date schedule.");
      const estimatedCostCents=integer(body.estimatedCostCents,0,MAX_COST_CENTS,"Enter a valid estimated cost.");
      const notes=txt(body.notes,1500);
      await withTx(account, async tx => {
        await checkedUnit(tx, unitId);
        const prior = await tx.get(MAINTENANCE_COLLECTIONS.schedules, scheduleId);
        if (prior && (str(prior, "unitId") !== unitId || !flag(prior, "active"))) conflict("That schedule is no longer available for editing.");
        const fields: Record<string, FieldValue> = { unitId, serviceName, intervalMiles, intervalDays, nextDueMiles, nextDueDate, active: true, updatedAt: now, updatedBy: email,
          priority: body.priority === undefined ? priority(str(prior,"priority")) : priority(body.priority),
          estimatedCostCents: body.estimatedCostCents === undefined ? nullableNumber(prior,"estimatedCostCents") : estimatedCostCents,
          notes: body.notes === undefined ? str(prior,"notes") : notes };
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
          const oneTime=schedule.intervalDays===null&&schedule.intervalMiles===null;
          tx.patch(MAINTENANCE_COLLECTIONS.schedules, scheduleId, {
            ...next, lastServiceDate: serviceDate, lastServiceMiles: miles, updatedAt: now, updatedBy: email,
            ...(oneTime ? {active:false,completedAt:now,completedBy:email} : {}),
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

// Private, owner-only attachments reuse HaulDirect's existing object storage.
async function uploadMaintenanceEvidence(account: Account, email: string, request: Request) {
  const length=Number(request.headers.get("content-length")??0);
  if(length>MAX_EVIDENCE_BYTES+100_000)throw new DispatchError("Choose a file under 4 MB.","too_large",413);
  const form=await request.formData();
  const unitId=id(form.get("unitId"),"Choose an equipment unit.");
  const targetId=id(form.get("targetId"),"Choose a maintenance item.");
  const target=form.get("target");
  if(target!=="schedule"&&target!=="record")invalid("Choose a service schedule or history record.");
  const attachment=form.get("file");
  if(!(attachment instanceof File)||attachment.size===0)invalid("Choose a receipt or photo.");
  if(attachment.size>MAX_EVIDENCE_BYTES)throw new DispatchError("Choose a file under 4 MB.","too_large",413);
  const unit=await fsGet(account,UNITS,unitId);
  const targetDoc=await fsGet(account,target==="schedule"?MAINTENANCE_COLLECTIONS.schedules:MAINTENANCE_COLLECTIONS.records,targetId);
  if(!unit||!targetDoc||str(targetDoc,"unitId")!==unitId)missingUnit();
  const bytes=await attachment.arrayBuffer(), b=new Uint8Array(bytes);
  const jpeg=b.length>3&&b[0]===255&&b[1]===216&&b[2]===255;
  const png=b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v);
  const pdf=b.length>=5&&[37,80,68,70,45].every((v,i)=>b[i]===v);
  const contentType=jpeg?"image/jpeg":png?"image/png":pdf?"application/pdf":"";
  if(!contentType)invalid("Choose a valid JPEG, PNG or PDF file.");
  const ext=jpeg?"jpg":png?"png":"pdf";
  const key="maintenance/"+unitId+"/"+target+"/"+targetId+"/"+crypto.randomUUID()+"."+ext;
  const name=attachment.name.replace(/[^A-Za-z0-9_.() -]/g,"_").slice(0,100)||"service-evidence";
  await putFile(key,bytes,contentType);
  try {
    await fsCreate(account,MAINTENANCE_COLLECTIONS.evidence,{unitId,target,targetId,key,name,contentType,createdAt:new Date().toISOString(),createdBy:email});
  }catch(error){try{await deletePrefix([key]);}catch{/* never delete another object's evidence */}throw error;}
}
async function downloadMaintenanceEvidence(account:Account, evidenceId:string) {
  const doc=await fsGet(account,MAINTENANCE_COLLECTIONS.evidence,id(evidenceId,"Choose a service attachment."));
  if(!doc)throw new DispatchError("Attachment not found.","not_found",404);
  const unitId=str(doc,"unitId"),target=str(doc,"target"),targetId=str(doc,"targetId");
  const key=str(doc,"key"),name=str(doc,"name").replace(/[^A-Za-z0-9_.() -]/g,"_").slice(0,100)||"service-evidence";
  const validTarget=target==="schedule"||target==="record";
  if(!validTarget||!key.startsWith("maintenance/"+unitId+"/"+target+"/"+targetId+"/"))throw new DispatchError("Attachment not found.","not_found",404);
  const linked=await fsGet(account,target==="schedule"?MAINTENANCE_COLLECTIONS.schedules:MAINTENANCE_COLLECTIONS.records,targetId);
  if(!linked||str(linked,"unitId")!==unitId||!(await fsGet(account,UNITS,unitId)))throw new DispatchError("Attachment not found.","not_found",404);
  const file=await getFile(key);
  if(!file)throw new DispatchError("Attachment not found.","not_found",404);
  const contentType=str(doc,"contentType");
  if(!["image/jpeg","image/png","application/pdf"].includes(contentType))invalid("Unsupported file.");
  return new Response(file.bytes,{headers:{"content-type":contentType,"content-disposition":'attachment; filename="'+name+'"',"cache-control":"private, no-store","x-content-type-options":"nosniff"}});
}

export async function handleMaintenance(request: Request): Promise<Response> {
  try {
    const auth = await authorizeOperator(request);
    if (!auth.ok) return auth.response;
    const account = serviceAccount();
    if (!account) return noStoreJson({ error: "HaulDirect maintenance isn't connected yet.", code: "demo" }, 409);
    if (request.method === "POST") {
      if((request.headers.get("content-type")??"").startsWith("multipart/form-data"))await uploadMaintenanceEvidence(account,auth.operator.email,request);
      else await maintenanceAction(account, auth.operator.email, await readJson(request));
    } else if (request.method === "GET") {
      const attachment=new URL(request.url).searchParams.get("evidenceId");
      if(attachment)return await downloadMaintenanceEvidence(account,attachment);
    } else return noStoreJson({ error: "Method not allowed." }, 405);
    return noStoreJson(await maintenanceSnapshot(account));
  } catch (error) { return dispatchResponse(error); }
}
