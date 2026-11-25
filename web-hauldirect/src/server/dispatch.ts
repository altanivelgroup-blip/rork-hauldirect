import {
  DATE_PATTERN,
  DEFAULT_DAILY_CAPACITY,
  MAX_DAILY_CAPACITY,
  MIN_DAILY_CAPACITY,
  TIME_PATTERN,
  TRACKING_DAYS,
  addDays,
  eachDate,
  emptyInspection,
  formatMoney,
  jobStatusLabel,
  vehicleLine,
  windowLabel,
} from "@/lib/haul";
import type {
  AssignedView,
  AvailabilityDay,
  DayState,
  DriverProfile,
  InspectionDraft,
  InspectionPhoto,
  OfferView,
  TrackingView,
} from "@/lib/haul";
import { noStoreJson } from "@/server/operator-auth";
import { lookupZip } from "@/server/lookups";
import {
  DispatchAbort,
  createAuthUser,
  deleteAuthUser,
  deletePrefix,
  flag,
  fsCreate,
  fsDelete,
  fsGet,
  fsList,
  fsPatch,
  fsQueryEqual,
  getFile,
  num,
  putFile,
  str,
  withTx,
} from "@/server/store";
import type { FsDoc } from "@/server/store";
import type { serviceAccount } from "@/server/firebase";

type Account = NonNullable<ReturnType<typeof serviceAccount>>;

const REQUESTS = "transportRequests";
const DRIVERS = "drivers";
const INSPECTIONS = "inspections";
const LOCKS = "capacityLocks";
const SETTINGS = "settings";
const TEST_RUN = "dispatch-preview";
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export class DispatchError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status = 409,
  ) {
    super(message);
  }
}

export function dispatchResponse(error: unknown): Response {
  if (error instanceof DispatchAbort || error instanceof DispatchError) {
    return noStoreJson({ ok: false, error: error.message, code: error.code }, error.status);
  }
  console.error(error);
  return noStoreJson({ ok: false, error: "Couldn't complete that. Try again shortly." }, 502);
}

function fail(error: unknown): never {
  if (error instanceof DispatchAbort || error instanceof DispatchError) {
    throw new DispatchError(error.message, error.code, error.status);
  }
  throw error;
}

function code(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function place(doc: FsDoc, key: string, zipKey: string): string {
  return str(doc, key) || str(doc, zipKey) || "—";
}

function vehicleOf(doc: FsDoc): string {
  return vehicleLine(num(doc, "vehicleYear"), str(doc, "vehicleMake"), str(doc, "vehicleModel"));
}

function jobStatusOf(doc: FsDoc): string {
  const job = str(doc, "jobStatus");
  if (job) return job;
  return str(doc, "status") === "confirmed" ? "confirmed" : "";
}

async function capacity(account: Account): Promise<number> {
  const doc = await fsGet(account, SETTINGS, "dispatch");
  const value = num(doc, "dailyCapacity");
  if (value >= MIN_DAILY_CAPACITY && value <= MAX_DAILY_CAPACITY) return value;
  return DEFAULT_DAILY_CAPACITY;
}

async function blockedMap(account: Account): Promise<Record<string, { reason: string; by: string }>> {
  const doc = await fsGet(account, SETTINGS, "calendar");
  return parseBlocked(str(doc, "blockedJson"));
}

function parseBlocked(raw: string): Record<string, { reason: string; by: string }> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) return {};
    const out: Record<string, { reason: string; by: string }> = {};
    for (const [date, value] of Object.entries(parsed)) {
      if (!DATE_PATTERN.test(date) || typeof value !== "object" || value === null) continue;
      const row = value as { reason?: unknown; by?: unknown };
      out[date] = { reason: typeof row.reason === "string" ? row.reason : "", by: typeof row.by === "string" ? row.by : "" };
    }
    return out;
  } catch {
    return {};
  }
}

function stateFor(count: number, cap: number, blocked: boolean): DayState {
  if (blocked || count >= cap) return "booked";
  if (count > 0) return "limited";
  return "open";
}

async function confirmedDocs(account: Account): Promise<FsDoc[]> {
  return fsQueryEqual(account, REQUESTS, "status", "confirmed", 1000);
}

export async function publicAvailability(account: Account, from: string, to: string): Promise<AvailabilityDay[]> {
  const [docs, cap, blocked] = await Promise.all([confirmedDocs(account), capacity(account), blockedMap(account)]);
  const saturated = docs.length >= 1000;
  const counts = new Map<string, number>();
  for (const doc of docs) {
    if (jobStatusOf(doc) === "cancelled") continue;
    const date = str(doc, "pickupDate");
    counts.set(date, (counts.get(date) ?? 0) + 1);
  }
  return eachDate(from, to).map((date) => ({
    date,
    state: saturated ? "booked" : stateFor(counts.get(date) ?? 0, cap, Boolean(blocked[date])),
  }));
}

export async function assertDateOpen(account: Account, date: string): Promise<void> {
  const days = await publicAvailability(account, date, date);
  if (days[0]?.state === "booked") {
    throw new DispatchError("That day is booked. Choose an open or limited day.", "booked", 422);
  }
}

async function touchLock(account: Account, date: string): Promise<void> {
  const result = await fsPatch(account, LOCKS, date, { date, touchedAt: new Date().toISOString() });
  if (!result.ok) throw new DispatchError("Couldn't lock that day. Try again.", "conflict");
}

async function countConfirmed(account: Account, date: string, tx: { queryEqual: (c: string, f: string, v: string, n?: number) => Promise<FsDoc[]> }): Promise<number> {
  const docs = await tx.queryEqual(REQUESTS, "pickupDate", date, 200);
  return docs.filter((doc) => str(doc, "status") === "confirmed" && jobStatusOf(doc) !== "cancelled").length;
}

export async function confirmRequest(account: Account, id: string, operatorEmail: string): Promise<{ decidedAt: string }> {
  const existing = await fsGet(account, REQUESTS, id);
  if (!existing) throw new DispatchError("That request no longer exists.", "not_found", 404);
  if (str(existing, "status") !== "new") {
    throw new DispatchError(`This request was already ${str(existing, "status")}.`, "already_decided");
  }
  const date = str(existing, "pickupDate");
  if (!DATE_PATTERN.test(date)) throw new DispatchError("This request has no pickup date.", "invalid", 422);
  await touchLock(account, date);
  const decidedAt = new Date().toISOString();
  try {
    await withTx(account, async (tx) => {
      const [request, lock, settings, calendar] = await Promise.all([
        tx.get(REQUESTS, id),
        tx.get(LOCKS, date),
        tx.get(SETTINGS, "dispatch"),
        tx.get(SETTINGS, "calendar"),
      ]);
      if (!request || !lock) throw new DispatchAbort("That request changed. Refresh and try again.", "conflict");
      if (str(request, "status") !== "new") {
        throw new DispatchAbort(`This request was already ${str(request, "status")}.`, "already_decided");
      }
      const cap = num(settings, "dailyCapacity") || DEFAULT_DAILY_CAPACITY;
      const blocked = Boolean(parseBlocked(str(calendar, "blockedJson"))[date]);
      const count = await countConfirmed(account, date, tx);
      if (blocked || count >= cap) {
        throw new DispatchAbort("That day is booked. Raise the daily capacity or choose another date.", "booked");
      }
      tx.patch(
        REQUESTS,
        id,
        {
          status: "confirmed",
          jobStatus: "confirmed",
          decidedAt,
          decidedBy: operatorEmail,
          latestUpdate: "Pickup confirmed",
          latestUpdateAt: decidedAt,
        },
        request.updateTime,
      );
      tx.patch(LOCKS, date, { touchedAt: decidedAt }, lock.updateTime);
    });
  } catch (error) {
    fail(error);
  }
  return { decidedAt };
}

export type OperatorJobInput = {
  vehicleYear: number;
  vehicleMake: string;
  vehicleModel: string;
  vin: string;
  pickupZip: string;
  deliveryZip: string;
  pickupStreet: string;
  deliveryStreet: string;
  pickupDate: string;
  deliveryDate: string;
  windowStart: string;
  windowEnd: string;
  equipment: string;
  payCents: number;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  notes: string;
  testRun: string;
};

export async function createOwnerJob(account: Account, operatorEmail: string, input: OperatorJobInput): Promise<{ id: string; reference: string }> {
  await assertDateOpen(account, input.pickupDate);
  await touchLock(account, input.pickupDate);
  const [pickupPlace, deliveryPlace] = await Promise.all([lookupZip(input.pickupZip), lookupZip(input.deliveryZip)]);
  const id = newId();
  const reference = `HD-${code(4)}`;
  const now = new Date().toISOString();
  try {
    await withTx(account, async (tx) => {
      const [lock, settings, calendar, taken] = await Promise.all([
        tx.get(LOCKS, input.pickupDate),
        tx.get(SETTINGS, "dispatch"),
        tx.get(SETTINGS, "calendar"),
        tx.get(REQUESTS, id),
      ]);
      if (!lock) throw new DispatchAbort("Couldn't lock that day. Try again.", "conflict");
      if (taken) throw new DispatchAbort("Couldn't save that job. Try again.", "conflict");
      const cap = num(settings, "dailyCapacity") || DEFAULT_DAILY_CAPACITY;
      const blocked = Boolean(parseBlocked(str(calendar, "blockedJson"))[input.pickupDate]);
      const count = await countConfirmed(account, input.pickupDate, tx);
      if (blocked || count >= cap) throw new DispatchAbort("That day is booked.", "booked");
      tx.create(REQUESTS, id, jobFields(input, reference, operatorEmail, pickupPlace, deliveryPlace, now));
      tx.patch(LOCKS, input.pickupDate, { touchedAt: now }, lock.updateTime);
    });
  } catch (error) {
    fail(error);
  }
  return { id, reference };
}

function jobFields(
  input: OperatorJobInput,
  reference: string,
  operatorEmail: string,
  pickupPlace: string | null,
  deliveryPlace: string | null,
  now: string,
): Record<string, string | number | boolean | null> {
  return {
    reference,
    status: "confirmed",
    jobStatus: "confirmed",
    source: "operator",
    testRun: input.testRun,
    vehicleYear: input.vehicleYear,
    vehicleMake: input.vehicleMake,
    vehicleModel: input.vehicleModel,
    vin: input.vin,
    pickupZip: input.pickupZip,
    pickupPlace: pickupPlace ?? "",
    deliveryZip: input.deliveryZip,
    deliveryPlace: deliveryPlace ?? "",
    pickupStreet: input.pickupStreet,
    deliveryStreet: input.deliveryStreet,
    pickupDate: input.pickupDate,
    deliveryDate: input.deliveryDate || input.pickupDate,
    windowStart: input.windowStart,
    windowEnd: input.windowEnd,
    deliveryWindowStart: "",
    deliveryWindowEnd: "",
    equipment: input.equipment,
    payCents: input.payCents,
    contactName: input.contactName,
    contactPhone: input.contactPhone,
    contactEmail: input.contactEmail,
    notes: input.notes,
    assignmentKind: "owner",
    assignedDriverId: `owner:${operatorEmail}`,
    assignedDriverName: "Owner",
    offerDriverId: "",
    offerStatus: "",
    trackingToken: "",
    trackingExpiresAt: "",
    trackingRevoked: false,
    shareInspection: false,
    latestUpdate: "Assigned to owner",
    latestUpdateAt: now,
    updatesJson: "[]",
    createdAt: now,
    decidedAt: now,
    decidedBy: operatorEmail,
  };
}

export async function operatorSchedule(account: Account, from: string, to: string) {
  const [confirmed, all, cap, blocked] = await Promise.all([
    confirmedDocs(account),
    fsQueryEqual(account, REQUESTS, "status", "new", 300),
    capacity(account),
    blockedMap(account),
  ]);
  const days = eachDate(from, to).map((date) => {
    const jobs = confirmed.filter((doc) => str(doc, "pickupDate") === date && jobStatusOf(doc) !== "cancelled");
    const pendingCount = all.filter((doc) => str(doc, "pickupDate") === date).length;
    return {
      date,
      state: stateFor(jobs.length, cap, Boolean(blocked[date])),
      confirmedCount: jobs.length,
      pendingCount,
      blocked: Boolean(blocked[date]),
      reason: blocked[date]?.reason ?? "",
      jobs: jobs.map(operatorJobCard),
    };
  });
  return { dailyCapacity: cap, days };
}

function operatorJobCard(doc: FsDoc) {
  return {
    id: doc.id,
    reference: str(doc, "reference"),
    vehicle: vehicleOf(doc),
    pickupPlace: place(doc, "pickupPlace", "pickupZip"),
    deliveryPlace: place(doc, "deliveryPlace", "deliveryZip"),
    pickupStreet: str(doc, "pickupStreet"),
    deliveryStreet: str(doc, "deliveryStreet"),
    windowLabel: windowLabel(str(doc, "windowStart"), str(doc, "windowEnd")),
    driver: str(doc, "assignedDriverName"),
    payLabel: formatMoney(num(doc, "payCents")),
    jobStatus: jobStatusOf(doc),
    statusLabel: jobStatusLabel(jobStatusOf(doc)),
    assignmentKind: str(doc, "assignmentKind"),
    offerStatus: str(doc, "offerStatus"),
  };
}

export async function setCapacity(account: Account, dailyCapacity: number): Promise<void> {
  if (dailyCapacity < MIN_DAILY_CAPACITY || dailyCapacity > MAX_DAILY_CAPACITY) {
    throw new DispatchError(`Capacity must be ${MIN_DAILY_CAPACITY}–${MAX_DAILY_CAPACITY}.`, "invalid", 422);
  }
  const result = await fsPatch(account, SETTINGS, "dispatch", { dailyCapacity });
  if (!result.ok) throw new DispatchError("Couldn't save capacity.", "conflict");
}

export async function setBlocked(account: Account, date: string, blocked: boolean, reason: string, by: string): Promise<void> {
  const current = await fsGet(account, SETTINGS, "calendar");
  const map = parseBlocked(str(current, "blockedJson"));
  if (blocked) map[date] = { reason, by };
  else delete map[date];
  const result = await fsPatch(account, SETTINGS, "calendar", { blockedJson: JSON.stringify(map) }, current?.updateTime || undefined);
  if (!result.ok) throw new DispatchError("That calendar changed. Try again.", "conflict");
}

export async function getJob(account: Account, id: string): Promise<FsDoc> {
  const doc = await fsGet(account, REQUESTS, id);
  if (!doc) throw new DispatchError("That transport no longer exists.", "not_found", 404);
  return doc;
}

export function operatorJobDetail(doc: FsDoc, origin: string) {
  const token = str(doc, "trackingToken");
  const active = Boolean(token) && !flag(doc, "trackingRevoked") && str(doc, "trackingExpiresAt") > new Date().toISOString();
  return {
    ...operatorJobCard(doc),
    status: str(doc, "status"),
    vin: str(doc, "vin"),
    pickupZip: str(doc, "pickupZip"),
    deliveryZip: str(doc, "deliveryZip"),
    pickupDate: str(doc, "pickupDate"),
    deliveryDate: str(doc, "deliveryDate") || str(doc, "pickupDate"),
    windowStart: str(doc, "windowStart"),
    windowEnd: str(doc, "windowEnd"),
    equipment: str(doc, "equipment"),
    payCents: num(doc, "payCents"),
    contactName: str(doc, "contactName"),
    contactPhone: str(doc, "contactPhone"),
    contactEmail: str(doc, "contactEmail"),
    notes: str(doc, "notes"),
    assignedDriverId: str(doc, "assignedDriverId"),
    offerDriverId: str(doc, "offerDriverId"),
    latestUpdate: str(doc, "latestUpdate"),
    latestUpdateAt: str(doc, "latestUpdateAt"),
    shareInspection: flag(doc, "shareInspection"),
    trackingUrl: active ? `${origin}/track/${token}` : "",
    trackingExpiresAt: active ? str(doc, "trackingExpiresAt") : "",
    pickupCapturedAt: str(doc, "pickupCapturedAt"),
    deliveryCapturedAt: str(doc, "deliveryCapturedAt"),
    inTransitAt: str(doc, "inTransitAt"),
    decidedAt: str(doc, "decidedAt"),
  };
}

export async function offerJob(account: Account, id: string, driverId: string, payCents: number): Promise<void> {
  const [job, driver] = await Promise.all([getJob(account, id), fsGet(account, DRIVERS, driverId)]);
  if (str(job, "status") !== "confirmed" || jobStatusOf(job) === "cancelled" || jobStatusOf(job) === "delivered") {
    throw new DispatchError("Only an open confirmed transport can be offered.", "invalid", 422);
  }
  if (!driver || !flag(driver, "active")) throw new DispatchError("Choose an active driver.", "not_found", 404);
  if (str(job, "assignedDriverId") && str(job, "offerStatus") === "accepted") {
    throw new DispatchError("Unassign the current driver before offering this load.", "conflict");
  }
  const result = await fsPatch(
    account,
    REQUESTS,
    id,
    {
      offerDriverId: driverId,
      offerStatus: "offered",
      payCents,
      assignmentKind: "",
      assignedDriverId: "",
      assignedDriverName: "",
      latestUpdate: `Offered to ${str(driver, "name")}`,
      latestUpdateAt: new Date().toISOString(),
    },
    job.updateTime,
  );
  if (!result.ok) throw new DispatchError("That transport changed. Refresh and try again.", "conflict");
}

export async function assignOwner(account: Account, id: string, operatorEmail: string): Promise<void> {
  const job = await getJob(account, id);
  if (str(job, "status") !== "confirmed") throw new DispatchError("Confirm the request before assigning it.", "invalid", 422);
  if (str(job, "offerStatus") === "accepted" && str(job, "assignmentKind") === "driver") {
    throw new DispatchError("Unassign the driver before assigning this to yourself.", "conflict");
  }
  const now = new Date().toISOString();
  const result = await fsPatch(
    account,
    REQUESTS,
    id,
    {
      assignmentKind: "owner",
      assignedDriverId: `owner:${operatorEmail}`,
      assignedDriverName: "Owner",
      offerDriverId: "",
      offerStatus: "",
      jobStatus: jobStatusOf(job) || "confirmed",
      latestUpdate: "Assigned to owner",
      latestUpdateAt: now,
    },
    job.updateTime,
  );
  if (!result.ok) throw new DispatchError("That transport changed. Refresh and try again.", "conflict");
}

export async function unassign(account: Account, id: string): Promise<void> {
  const job = await getJob(account, id);
  if (jobStatusOf(job) !== "confirmed" && jobStatusOf(job) !== "") {
    throw new DispatchError("A transport that has already been picked up stays with its driver.", "invalid", 422);
  }
  const result = await fsPatch(
    account,
    REQUESTS,
    id,
    { assignmentKind: "", assignedDriverId: "", assignedDriverName: "", offerDriverId: "", offerStatus: "" },
    job.updateTime,
  );
  if (!result.ok) throw new DispatchError("That transport changed. Refresh and try again.", "conflict");
}

export async function cancelJob(account: Account, id: string): Promise<void> {
  const job = await getJob(account, id);
  if (jobStatusOf(job) === "delivered") throw new DispatchError("A delivered transport can't be cancelled.", "invalid", 422);
  const now = new Date().toISOString();
  const result = await fsPatch(
    account,
    REQUESTS,
    id,
    {
      status: "cancelled",
      jobStatus: "cancelled",
      offerStatus: "",
      offerDriverId: "",
      latestUpdate: "Cancelled",
      latestUpdateAt: now,
    },
    job.updateTime,
  );
  if (!result.ok) throw new DispatchError("That transport changed. Refresh and try again.", "conflict");
}

export async function reschedule(account: Account, id: string, pickupDate: string): Promise<void> {
  if (!DATE_PATTERN.test(pickupDate)) throw new DispatchError("Choose a pickup date.", "invalid", 422);
  const job = await getJob(account, id);
  if (str(job, "status") !== "confirmed") throw new DispatchError("Only a confirmed transport can be rescheduled.", "invalid", 422);
  if (jobStatusOf(job) !== "confirmed") throw new DispatchError("This transport has already started.", "invalid", 422);
  await touchLock(account, pickupDate);
  const now = new Date().toISOString();
  try {
    await withTx(account, async (tx) => {
      const [request, lock, settings, calendar] = await Promise.all([
        tx.get(REQUESTS, id),
        tx.get(LOCKS, pickupDate),
        tx.get(SETTINGS, "dispatch"),
        tx.get(SETTINGS, "calendar"),
      ]);
      if (!request || !lock) throw new DispatchAbort("That transport changed. Refresh and try again.", "conflict");
      const cap = num(settings, "dailyCapacity") || DEFAULT_DAILY_CAPACITY;
      const blocked = Boolean(parseBlocked(str(calendar, "blockedJson"))[pickupDate]);
      const count = await countConfirmed(account, pickupDate, tx);
      const already = str(request, "pickupDate") === pickupDate && str(request, "status") === "confirmed";
      if (blocked || (!already && count >= cap)) throw new DispatchAbort("That day is booked.", "booked");
      tx.patch(REQUESTS, id, { pickupDate, latestUpdate: "Pickup date changed", latestUpdateAt: now }, request.updateTime);
      tx.patch(LOCKS, pickupDate, { touchedAt: now }, lock.updateTime);
    });
  } catch (error) {
    fail(error);
  }
}

export async function issueTracking(account: Account, id: string, origin: string, revoke = false): Promise<string> {
  const job = await getJob(account, id);
  if (str(job, "status") !== "confirmed" && str(job, "status") !== "cancelled") {
    throw new DispatchError("Confirm the transport before sharing a tracking link.", "invalid", 422);
  }
  if (revoke) {
    const result = await fsPatch(account, REQUESTS, id, { trackingRevoked: true }, job.updateTime);
    if (!result.ok) throw new DispatchError("That transport changed. Refresh and try again.", "conflict");
    return "";
  }
  const token = crypto.randomUUID().replace(/-/g, "") + code(6);
  const expires = new Date(Date.now() + TRACKING_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const result = await fsPatch(
    account,
    REQUESTS,
    id,
    { trackingToken: token, trackingExpiresAt: expires, trackingRevoked: false },
    job.updateTime,
  );
  if (!result.ok) throw new DispatchError("That transport changed. Refresh and try again.", "conflict");
  return `${origin}/track/${token}`;
}

export async function setShareInspection(account: Account, id: string, share: boolean): Promise<void> {
  const job = await getJob(account, id);
  const result = await fsPatch(account, REQUESTS, id, { shareInspection: share }, job.updateTime);
  if (!result.ok) throw new DispatchError("That transport changed. Refresh and try again.", "conflict");
}

export async function listDrivers(account: Account): Promise<DriverProfile[]> {
  const docs = await fsList(account, DRIVERS, 100);
  return docs.map(driverProfile).filter((driver) => driver.email !== "");
}

function driverProfile(doc: FsDoc): DriverProfile {
  return {
    id: doc.id,
    name: str(doc, "name"),
    email: str(doc, "email"),
    phone: str(doc, "phone"),
    carrier: str(doc, "carrier"),
    truck: str(doc, "truck"),
    trailer: str(doc, "trailer"),
    available: flag(doc, "available"),
    active: flag(doc, "active"),
  };
}

export async function createDriver(
  account: Account,
  apiKey: string,
  input: Omit<DriverProfile, "id" | "available" | "active"> & { password: string },
): Promise<{ driver: DriverProfile; passwordNote: string }> {
  const email = input.email.trim().toLowerCase();
  const existing = await fsQueryEqual(account, DRIVERS, "emailLower", email, 5);
  if (existing.some((doc) => flag(doc, "active"))) {
    throw new DispatchError("A driver with that email already exists.", "exists", 409);
  }
  const authUser = apiKey ? await createAuthUser(apiKey, email, input.password) : { uid: "", created: false, passwordSet: false };
  const doc = await fsCreate(account, DRIVERS, {
    name: input.name.trim(),
    email,
    emailLower: email,
    phone: input.phone,
    carrier: input.carrier.trim(),
    truck: input.truck.trim(),
    trailer: input.trailer.trim(),
    available: true,
    active: true,
    firebaseUid: authUser.uid,
    testRun: input.name.trim().startsWith("TEST") ? TEST_RUN : "",
    createdAt: new Date().toISOString(),
  });
  return {
    driver: driverProfile(doc),
    passwordNote: authUser.passwordSet
      ? "Initial password set. Share it with the driver once."
      : authUser.created
        ? "Driver profile saved."
        : "That email already has a sign-in. They can use their existing password.",
  };
}

export async function setDriverActive(account: Account, id: string, active: boolean): Promise<void> {
  const result = await fsPatch(account, DRIVERS, id, { active });
  if (!result.ok) throw new DispatchError("Couldn't update that driver.", "conflict");
}

export async function driverByEmail(account: Account, email: string): Promise<DriverProfile | null> {
  const docs = await fsQueryEqual(account, DRIVERS, "emailLower", email.trim().toLowerCase(), 5);
  const match = docs.find((doc) => flag(doc, "active"));
  return match ? driverProfile(match) : null;
}

export async function setDriverAvailable(account: Account, driverId: string, available: boolean): Promise<void> {
  const result = await fsPatch(account, DRIVERS, driverId, { available });
  if (!result.ok) throw new DispatchError("Couldn't update availability.", "conflict");
}

function offerView(doc: FsDoc): OfferView {
  return {
    id: doc.id,
    reference: str(doc, "reference"),
    vehicle: vehicleOf(doc),
    pickupPlace: place(doc, "pickupPlace", "pickupZip"),
    deliveryPlace: place(doc, "deliveryPlace", "deliveryZip"),
    pickupDate: str(doc, "pickupDate"),
    windowLabel: windowLabel(str(doc, "windowStart"), str(doc, "windowEnd")),
    equipment: str(doc, "equipment") || "Open",
    payLabel: formatMoney(num(doc, "payCents")),
  };
}

function assignedView(doc: FsDoc, origin: string): AssignedView {
  const token = str(doc, "trackingToken");
  const active = Boolean(token) && !flag(doc, "trackingRevoked") && str(doc, "trackingExpiresAt") > new Date().toISOString();
  return {
    ...offerView(doc),
    jobStatus: jobStatusOf(doc),
    statusLabel: jobStatusLabel(jobStatusOf(doc)),
    pickupStreet: str(doc, "pickupStreet"),
    deliveryStreet: str(doc, "deliveryStreet"),
    pickupZip: str(doc, "pickupZip"),
    deliveryZip: str(doc, "deliveryZip"),
    deliveryDate: str(doc, "deliveryDate") || str(doc, "pickupDate"),
    deliveryWindowLabel: windowLabel(str(doc, "deliveryWindowStart"), str(doc, "deliveryWindowEnd")),
    contactName: str(doc, "contactName"),
    contactPhone: str(doc, "contactPhone"),
    vin: str(doc, "vin"),
    latestUpdate: str(doc, "latestUpdate"),
    trackingUrl: active ? `${origin}/track/${token}` : "",
  };
}

export async function driverBoard(account: Account, driverId: string, origin: string): Promise<{ offers: OfferView[]; assigned: AssignedView[] }> {
  const [offered, assigned] = await Promise.all([
    fsQueryEqual(account, REQUESTS, "offerDriverId", driverId, 50),
    fsQueryEqual(account, REQUESTS, "assignedDriverId", driverId, 50),
  ]);
  return {
    offers: offered.filter((doc) => str(doc, "offerStatus") === "offered" && str(doc, "status") === "confirmed").map(offerView),
    assigned: assigned
      .filter((doc) => str(doc, "assignmentKind") === "driver" && jobStatusOf(doc) !== "cancelled")
      .map((doc) => assignedView(doc, origin)),
  };
}

export async function decideOffer(account: Account, driverId: string, driverName: string, requestId: string, accept: boolean): Promise<void> {
  try {
    await withTx(account, async (tx) => {
      const request = await tx.get(REQUESTS, requestId);
      if (!request) throw new DispatchAbort("That offer is no longer available.", "not_found", 404);
      if (str(request, "offerDriverId") !== driverId || str(request, "offerStatus") !== "offered") {
        throw new DispatchAbort("That offer was already taken or withdrawn.", "conflict");
      }
      if (str(request, "assignedDriverId")) throw new DispatchAbort("That load is already assigned.", "conflict");
      const now = new Date().toISOString();
      tx.patch(
        REQUESTS,
        requestId,
        accept
          ? {
              offerStatus: "accepted",
              assignmentKind: "driver",
              assignedDriverId: driverId,
              assignedDriverName: driverName,
              latestUpdate: `Accepted by ${driverName}`,
              latestUpdateAt: now,
            }
          : { offerStatus: "declined", offerDriverId: "", latestUpdate: "Offer declined", latestUpdateAt: now },
        request.updateTime,
      );
    });
  } catch (error) {
    fail(error);
  }
}

function inspectionId(requestId: string, phase: "pickup" | "delivery"): string {
  return `${requestId}__${phase}`;
}

export async function readInspection(account: Account, requestId: string, phase: "pickup" | "delivery"): Promise<InspectionDraft | null> {
  const doc = await fsGet(account, INSPECTIONS, inspectionId(requestId, phase));
  if (!doc) return null;
  return parseDraft(str(doc, "draftJson"), phase);
}

function parseDraft(raw: string, phase: "pickup" | "delivery"): InspectionDraft {
  const base = emptyInspection(phase);
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw) as Partial<InspectionDraft>;
    return {
      ...base,
      ...parsed,
      phase,
      checklist: Array.isArray(parsed.checklist) ? parsed.checklist : base.checklist,
      pins: Array.isArray(parsed.pins) ? parsed.pins : [],
      photos: Array.isArray(parsed.photos) ? parsed.photos : [],
      signed: parsed.signed === true,
    };
  } catch {
    return base;
  }
}

async function assignedDriverJob(account: Account, driverId: string, requestId: string): Promise<FsDoc> {
  const job = await getJob(account, requestId);
  if (str(job, "assignedDriverId") !== driverId || str(job, "assignmentKind") !== "driver") {
    throw new DispatchError("This transport isn't assigned to you.", "forbidden", 403);
  }
  return job;
}

export async function saveInspection(
  account: Account,
  driverId: string,
  requestId: string,
  draft: InspectionDraft,
): Promise<InspectionDraft> {
  await assignedDriverJob(account, driverId, requestId);
  const phase = draft.phase === "delivery" ? "delivery" : "pickup";
  const id = inspectionId(requestId, phase);
  const existing = await fsGet(account, INSPECTIONS, id);
  if (existing && flag(existing, "signed")) throw new DispatchError("This inspection is already signed.", "locked", 409);
  const next: InspectionDraft = { ...draft, phase, updatedAt: new Date().toISOString(), signed: false, signedAt: null };
  const fields = {
    requestId,
    phase,
    driverId,
    draftJson: JSON.stringify(next),
    signed: false,
    signedAt: "",
    signerName: next.signerName,
    updatedAt: next.updatedAt,
  };
  const result = existing
    ? await fsPatch(account, INSPECTIONS, id, fields, existing.updateTime)
    : await fsPatch(account, INSPECTIONS, id, fields);
  if (!result.ok) throw new DispatchError("The inspection changed on another device. Reload it.", "conflict");
  return next;
}

export async function signInspection(
  account: Account,
  driverId: string,
  requestId: string,
  phase: "pickup" | "delivery",
  signerName: string,
): Promise<void> {
  await assignedDriverJob(account, driverId, requestId);
  const id = inspectionId(requestId, phase);
  const existing = await fsGet(account, INSPECTIONS, id);
  if (!existing) throw new DispatchError("Save the inspection before signing.", "invalid", 422);
  if (flag(existing, "signed")) return;
  const draft = parseDraft(str(existing, "draftJson"), phase);
  if (signerName.trim().length < 2) throw new DispatchError("Enter the signer's name.", "invalid", 422);
  if (!str(existing, "signatureKey") && !draft.signed) {
    const signature = await getFile(`inspections/${requestId}/${phase}/signature.png`);
    if (!signature) throw new DispatchError("Add a signature before finishing.", "invalid", 422);
  }
  const now = new Date().toISOString();
  const next = { ...draft, signerName: signerName.trim(), signed: true, signedAt: now, updatedAt: now };
  const result = await fsPatch(
    account,
    INSPECTIONS,
    id,
    { draftJson: JSON.stringify(next), signed: true, signedAt: now, signerName: signerName.trim(), updatedAt: now, signatureKey: `inspections/${requestId}/${phase}/signature.png` },
    existing.updateTime,
  );
  if (!result.ok) throw new DispatchError("The inspection changed. Reload it.", "conflict");
}

export async function saveInspectionFile(
  account: Account,
  driverId: string,
  requestId: string,
  phase: "pickup" | "delivery",
  kind: "photo" | "signature",
  photoId: string,
  label: string,
  bytes: ArrayBuffer,
  contentType: string,
): Promise<InspectionPhoto | null> {
  await assignedDriverJob(account, driverId, requestId);
  if (kind === "signature") {
    await putFile(`inspections/${requestId}/${phase}/signature.png`, bytes, contentType || "image/png");
    return null;
  }
  const id = photoId || newId();
  const key = `inspections/${requestId}/${phase}/${id}.jpg`;
  await putFile(key, bytes, "image/jpeg");
  const existing = await fsGet(account, INSPECTIONS, inspectionId(requestId, phase));
  const draft = parseDraft(str(existing, "draftJson"), phase);
  const photo = { id, label: label || "Photo", key };
  const photos = [...draft.photos.filter((item) => item.id !== id), photo];
  await saveInspection(account, driverId, requestId, { ...draft, photos, phase });
  return photo;
}

const NEXT_STATUS: Record<string, string> = { confirmed: "picked_up", picked_up: "in_transit", in_transit: "delivered" };

export async function advanceJob(
  account: Account,
  driverId: string,
  requestId: string,
  next: string,
  location: { label: string; latitude: string; longitude: string },
): Promise<void> {
  const job = await assignedDriverJob(account, driverId, requestId);
  const current = jobStatusOf(job) || "confirmed";
  if (NEXT_STATUS[current] !== next) throw new DispatchError("That status can't be set from here.", "invalid", 422);
  if (next === "picked_up" || next === "delivered") {
    const phase = next === "picked_up" ? "pickup" : "delivery";
    const inspection = await fsGet(account, INSPECTIONS, inspectionId(requestId, phase));
    if (!inspection || !flag(inspection, "signed")) {
      throw new DispatchError(`Sign the ${phase} inspection before marking this ${next === "picked_up" ? "picked up" : "delivered"}.`, "invalid", 422);
    }
    if (!location.label && !location.latitude) {
      throw new DispatchError("Capture the location, or type the place, before continuing.", "invalid", 422);
    }
  }
  const now = new Date().toISOString();
  const label = jobStatusLabel(next);
  const updates = parseUpdates(str(job, "updatesJson"));
  updates.push({ at: now, status: next, text: label, place: location.label });
  const fields: Record<string, string | number | boolean | null> = {
    jobStatus: next,
    latestUpdate: location.label ? `${label} · ${location.label}` : label,
    latestUpdateAt: now,
    updatesJson: JSON.stringify(updates.slice(-20)),
  };
  if (next === "picked_up") {
    fields.pickupCapturedAt = now;
    fields.pickupLat = location.latitude;
    fields.pickupLng = location.longitude;
    fields.pickupPlaceLabel = location.label;
  }
  if (next === "in_transit") fields.inTransitAt = now;
  if (next === "delivered") {
    fields.deliveryCapturedAt = now;
    fields.deliveryLat = location.latitude;
    fields.deliveryLng = location.longitude;
    fields.deliveryPlaceLabel = location.label;
  }
  const result = await fsPatch(account, REQUESTS, requestId, fields, job.updateTime);
  if (!result.ok) throw new DispatchError("That transport changed. Refresh and try again.", "conflict");
}

function parseUpdates(raw: string): Array<{ at: string; status: string; text: string; place: string }> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as Array<{ at: string; status: string; text: string; place: string }>) : [];
  } catch {
    return [];
  }
}

export async function trackingByToken(account: Account, token: string): Promise<{ kind: "missing" } | { kind: "expired" } | { kind: "live"; view: TrackingView; id: string }> {
  if (!/^[A-Za-z0-9]{16,80}$/.test(token)) return { kind: "missing" };
  const docs = await fsQueryEqual(account, REQUESTS, "trackingToken", token, 2);
  const doc = docs[0];
  if (!doc) return { kind: "missing" };
  if (flag(doc, "trackingRevoked") || str(doc, "trackingExpiresAt") <= new Date().toISOString()) return { kind: "expired" };
  const status = jobStatusOf(doc) || "confirmed";
  const pickupSigned = await fsGet(account, INSPECTIONS, inspectionId(doc.id, "pickup"));
  const deliverySigned = await fsGet(account, INSPECTIONS, inspectionId(doc.id, "delivery"));
  return {
    kind: "live",
    id: doc.id,
    view: {
      reference: str(doc, "reference"),
      vehicle: vehicleOf(doc),
      status,
      statusLabel: jobStatusLabel(status),
      latestUpdate: str(doc, "latestUpdate") || "Pickup confirmed",
      latestUpdateAt: str(doc, "latestUpdateAt") || str(doc, "decidedAt"),
      pickupPlace: place(doc, "pickupPlace", "pickupZip"),
      deliveryPlace: place(doc, "deliveryPlace", "deliveryZip"),
      pickupWindow: `${str(doc, "pickupDate")} · ${windowLabel(str(doc, "windowStart"), str(doc, "windowEnd"))}`,
      deliveryWindow: `${str(doc, "deliveryDate") || str(doc, "pickupDate")} · ${windowLabel(str(doc, "deliveryWindowStart"), str(doc, "deliveryWindowEnd"))}`,
      hasReport: flag(doc, "shareInspection") && (flag(pickupSigned, "signed") || flag(deliverySigned, "signed")),
    },
  };
}

export async function deleteTestJob(account: Account, id: string): Promise<void> {
  const job = await fsGet(account, REQUESTS, id);
  if (!job) return;
  if (str(job, "testRun") !== TEST_RUN || !str(job, "contactName").startsWith("TEST")) {
    throw new DispatchError("Only this preview's marked test transport can be removed.", "forbidden", 403);
  }
  const keys = ["pickup", "delivery"].flatMap((phase) => [
    `inspections/${id}/${phase}/signature.png`,
    ...parseDraft(str(job, "draftJson"), "pickup").photos.map((photo) => photo.key),
  ]);
  for (const phase of ["pickup", "delivery"] as const) {
    const inspection = await fsGet(account, INSPECTIONS, inspectionId(id, phase));
    if (inspection) {
      keys.push(...parseDraft(str(inspection, "draftJson"), phase).photos.map((photo) => photo.key));
      keys.push(`inspections/${id}/${phase}/signature.png`);
      await fsDelete(account, INSPECTIONS, inspectionId(id, phase));
    }
  }
  await deletePrefix([...new Set(keys)]);
  await fsDelete(account, REQUESTS, id);
}

export async function deleteTestDriver(account: Account, id: string): Promise<void> {
  const driver = await fsGet(account, DRIVERS, id);
  if (!driver) return;
  if (str(driver, "testRun") !== TEST_RUN || !str(driver, "name").startsWith("TEST")) {
    throw new DispatchError("Only this preview's marked test driver can be removed.", "forbidden", 403);
  }
  await deleteAuthUser(account, str(driver, "email"));
  await fsDelete(account, DRIVERS, id);
}

export function validTime(value: string): boolean {
  return value === "" || TIME_PATTERN.test(value);
}

export { addDays };
