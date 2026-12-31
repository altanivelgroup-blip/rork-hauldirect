import { EQUIPMENT_DETAIL_FIELDS, equipmentDetails } from "@/lib/equipment-profile";
import { DATE_PATTERN, TIME_PATTERN } from "@/lib/haul";
import { FREIGHT_CATEGORIES, FREIGHT_NUMBERS, kindOf, VIN_PATTERN } from "@/lib/shipment-creation";
import type { DriverProfile } from "@/lib/haul";
import { EQUIPMENT, LOAD_STATUSES, OWNER_DRIVER, ratePerMileCents } from "@/lib/fleet";
import type { FleetLoad, FleetSnapshot, FleetUnit, LoadStatus, Phase, Signoff } from "@/lib/fleet";
import { INVOICES, LEADS, autoSend, contactFields, deleteTestBilling, ensureInvoice, markPaid, readProfile, saveProfile, sendInvoice, sending, setLeadStatus, toInvoice, toLead } from "@/server/billing";
import { canAddEvidencePhoto, deliveryEvidenceLocked, MAX_PHASE_PHOTOS, missingEvidenceForAdvance, photoEvidenceConfirmed, evidenceConfirmationIssue } from "@/lib/evidence";
import { fleetDocumentReady } from "@/lib/fleet-documents";
import { signoffs, toLoad } from "@/server/fleet-load";
import { DispatchError, driverByEmail, listDrivers } from "@/server/dispatch";
import { checkFirebaseIdToken, operatorEmails, serviceAccount } from "@/server/firebase";
import { noStoreJson } from "@/server/operator-auth";
import { deletePrefix, fsCreate, fsDelete, fsGet, fsList, num, putFile, str, withTx } from "@/server/store";
import type { FieldValue, FsDoc } from "@/server/store";

// Self-dispatch fleet. Its own collections, so customer transportRequests and calendar capacity are never touched.
const LOADS = "fleetLoads";
const UNITS = "fleetUnits";

type Account = NonNullable<ReturnType<typeof serviceAccount>>;

export type FleetUser =
  | { role: "owner"; email: string }
  | { role: "driver"; email: string; driver: DriverProfile };

// Operators own the fleet. Active drivers see and update only loads assigned to them.
export async function authorizeFleet(
  request: Request,
): Promise<{ ok: true; user: FleetUser; account: Account } | { ok: false; response: Response }> {
  const deny = (error: string, code: string, status: number) => ({
    ok: false as const,
    response: noStoreJson({ ok: false, error, code }, status),
  });
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return deny("Sign in to open the dashboard.", "signed_out", 401);
  const check = await checkFirebaseIdToken(token);
  if (!check.ok) return deny("Your session expired. Sign in again.", "session_expired", 401);
  const account = serviceAccount();
  if (!account) return deny("The dashboard isn't connected yet.", "demo", 409);
  const email = check.operator.email;
  if (operatorEmails().has(email)) return { ok: true, account, user: { role: "owner", email } };
  const driver = await driverByEmail(account, email);
  if (!driver) return deny(`${email} doesn't have dashboard access.`, "no_access", 403);
  return { ok: true, account, user: { role: "driver", email, driver } };
}

function toUnit(doc: FsDoc, loads: FleetLoad[]): FleetUnit {
  const details = Object.fromEntries(EQUIPMENT_DETAIL_FIELDS.filter(key => str(doc,key)).map(key => [key, str(doc,key)]));
  return {
    id: doc.id,
    revision: doc.updateTime,
    kind: str(doc, "kind") === "trailer" ? "trailer" : "truck",
    unitNumber: str(doc, "unitNumber"),
    specs: str(doc, "specs"),
    status: str(doc, "status") === "maintenance" ? "maintenance" : "available",
    driverId: str(doc, "driverId"),
    ...(Object.keys(details).length ? {details} : {}),
    onLoad: loads.some((load) => load.truckId === doc.id && load.status !== "delivered"),
  };
}

export async function snapshot(account: Account, user: FleetUser, origin: string): Promise<FleetSnapshot> {
  const owner = user.role === "owner";
  const [loadDocs, unitDocs, profile, invoiceDocs, leadDocs] = await Promise.all([
    fsList(account, LOADS, 1000),
    fsList(account, UNITS, 200),
    readProfile(account, origin),
    owner ? fsList(account, INVOICES, 1000) : [],
    owner ? fsList(account, LEADS, 500) : [],
  ]);
  const all = loadDocs.map(toLoad).sort((a, b) => a.pickupDate.localeCompare(b.pickupDate));
  const units = unitDocs.map((doc) => toUnit(doc, all)).sort((a, b) => a.unitNumber.localeCompare(b.unitNumber));

  if (user.role === "driver") {
    // Shipper contact details stay with the owner.
    const loads = all
      .filter((load) => load.driverId === user.driver.id)
      .map((load) => ({ ...load, contact: { name: "", email: "", phone: "", lang: "en" as const, autoSend: false }, invoiceId: "" }));
    const mine = new Set(loads.filter(load=>load.status !== "delivered").map((load) => load.truckId));
    return {
      equipmentVersion: 1,
      documentsVersion: 1,
      me: { role: "driver", driverId: user.driver.id, name: user.driver.name },
      units: units.filter((unit) => mine.has(unit.id) || unit.driverId === user.driver.id),
      loads,
      drivers: [{ id: user.driver.id, name: user.driver.name, active: true }],
      kpis: null,
      invoices: [],
      leads: [],
      profile,
      sending: { email: false, sms: false },
    };
  }

  const drivers = (await listDrivers(account)).filter((d) => d.active).map((d) => ({ id: d.id, name: d.name, active: true }));
  const since = Date.now() - 30 * 86_400_000;
  const recent = new Set(
    loadDocs.filter((doc) => str(doc, "status") === "delivered" && Date.parse(str(doc, "deliveredAt")) >= since).map((d) => d.id),
  );
  const active = all.filter((load) => load.status !== "delivered");
  const rated = all.filter((load) => load.status !== "delivered" || recent.has(load.id));
  const miles = rated.reduce((sum, l) => sum + l.loadedMiles + l.deadheadMiles, 0);
  return {
    equipmentVersion: 1,
      documentsVersion: 1,
    me: { role: "owner", driverId: OWNER_DRIVER, name: user.email },
    units,
    loads: all,
    drivers,
    invoices: invoiceDocs.flatMap((doc) => {
      const load = loadDocs.find((l) => l.id === str(doc, "loadId"));
      return load ? [toInvoice(doc, load, profile?.companyName ?? "", origin)] : [];
    }),
    leads: leadDocs.filter((d) => str(d, "status") === "pending").map(toLead).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    profile,
    sending: sending(),
    kpis: {
      activeLoads: active.length,
      availableTrucks: units.filter((u) => u.kind === "truck" && u.status === "available" && !u.onLoad).length,
      gross30Cents: all.filter((l) => recent.has(l.id)).reduce((sum, l) => sum + l.rateCents, 0),
      avgRatePerMileCents: ratePerMileCents({
        rateCents: rated.reduce((sum, l) => sum + l.rateCents, 0),
        loadedMiles: miles,
        deadheadMiles: 0,
      }),
    },
  };
}

function text(body: Record<string, unknown>, key: string, max: number): string {
  const value = body[key];
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function invalid(message: string): never {
  throw new DispatchError(message, "invalid", 422);
}

function whole(body: Record<string, unknown>, key: string, max: number): number {
  const value = Number(body[key] ?? 0);
  if (!Number.isInteger(value) || value < 0 || value > max) invalid(`Check ${key}.`);
  return value;
}

function requireOwner(user: FleetUser): asserts user is Extract<FleetUser, { role: "owner" }> {
  if (user.role !== "owner") throw new DispatchError("Only the owner can do that.", "forbidden", 403);
}

async function checkAssignment(account: Account, truckId: string, driverId: string, currentTruck = "") {
  const truck = truckId ? await fsGet(account, UNITS, truckId) : null;
  if (!truck || str(truck, "kind") !== "truck") invalid("Choose a truck.");
  if (str(truck, "status") === "maintenance" && truckId !== currentTruck) invalid("That truck is in the shop.");
  if (driverId !== OWNER_DRIVER) {
    const drivers = await listDrivers(account);
    if (!drivers.some((d) => d.id === driverId && d.active)) invalid("Choose a driver.");
  }
}

function testRunOf(body: Record<string, unknown>): string {
  return body.testRun === "dispatch-preview" ? "dispatch-preview" : "";
}

async function createLoad(account: Account, body: Record<string, unknown>, email: string) {
  const originState = text(body, "originState", 2).toUpperCase();
  const destState = text(body, "destState", 2).toUpperCase();
  const originCity = text(body, "originCity", 60);
  const destCity = text(body, "destCity", 60);
  if (!originCity || !destCity || !/^[A-Z]{2}$/.test(originState) || !/^[A-Z]{2}$/.test(destState)) {
    invalid("Enter both cities and two-letter states.");
  }
  const pickupDate = text(body, "pickupDate", 10);
  const deliveryDate = text(body, "deliveryDate", 10);
  if (!DATE_PATTERN.test(pickupDate) || !DATE_PATTERN.test(deliveryDate) || deliveryDate < pickupDate) {
    invalid("Delivery must be on or after pickup.");
  }
  const windows: Record<string, string> = {};
  for (const key of ["pickupStart", "pickupEnd", "deliveryStart", "deliveryEnd"]) {
    const value = text(body, key, 5);
    if (value && !TIME_PATTERN.test(value)) invalid("Use a 24-hour time, like 14:30.");
    windows[key] = value;
  }
  const equipment = EQUIPMENT.find((e) => e === body.equipment);
  if (!equipment) invalid("Choose the equipment type.");
  // New web clients choose a cargo type. Older native clients do not send
  // shipmentKind and continue through the existing compatibility path.
  const kind = kindOf(body.shipmentKind);
  if (body.shipmentKind !== undefined && !kind) invalid("Choose Auto or Freight.");
  if (kind && (!text(body, "originStreet", 160) || !text(body, "destStreet", 160))) invalid("Enter pickup and delivery street addresses.");
  const vin = kind === "freight" ? "" : text(body, "vin", 17).toUpperCase();
  if (vin && !VIN_PATTERN.test(vin)) invalid("A VIN is 17 letters and numbers, with no I, O, or Q.");
  if (kind === "auto" && (!VIN_PATTERN.test(typeof body.vin === "string" ? body.vin.trim().toUpperCase() : "") || !VIN_PATTERN.test(vin) || !/^\d{4}$/.test(text(body, "year", 4)) || !text(body, "make", 40) || !text(body, "model", 60))) invalid("Enter a VIN, year, make and model.");
  const cargoFields: Record<string, FieldValue> = kind ? { shipmentKind: kind } : {};
  if (kind === "freight") {
    const category = text(body, "freightCategory", 30);
    if (!text(body, "commodity", 120) || !FREIGHT_CATEGORIES.some(([key]) => key === category)) invalid("Enter a commodity and category.");
    cargoFields.freightCategory = category;
    for (const [key,,,max] of FREIGHT_NUMBERS) cargoFields[key] = whole(body, key, max);
    if (!cargoFields.freightWeightLbs) invalid("Enter the freight weight.");
  }
  const rateCents = whole(body, "rateCents", 100_000_000);
  const loadedMiles = whole(body, "loadedMiles", 20_000);
  if (rateCents === 0 || loadedMiles === 0) invalid("Enter the gross rate and loaded miles.");
  const truckId = text(body, "truckId", 100);
  const driverId = text(body, "driverId", 100);
  await checkAssignment(account, truckId, driverId);
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const reference = "FL-" + [...bytes].map((b) => "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"[b % 32]).join("");
  const fields: Record<string, FieldValue> = {
    reference,
    ...cargoFields,
    originBusiness: text(body, "originBusiness", 120),
    originStreet: text(body, "originStreet", 160),
    originZip: text(body, "originZip", 10),
    originContactName: text(body, "originContactName", 100),
    originContactPhone: text(body, "originContactPhone", 30),
    destBusiness: text(body, "destBusiness", 120),
    destStreet: text(body, "destStreet", 160),
    destZip: text(body, "destZip", 10),
    destContactName: text(body, "destContactName", 100),
    destContactPhone: text(body, "destContactPhone", 30),
    vehicleTrim: kind === "freight" ? "" : text(body, "vehicleTrim", 60),
    vehicleBody: kind === "freight" ? "" : text(body, "vehicleBody", 60),
    vehicleDrive: kind === "freight" ? "" : text(body, "vehicleDrive", 60),
    vehicleColor: kind === "freight" ? "" : text(body, "vehicleColor", 60),
    odometer: kind === "freight" ? "" : text(body, "odometer", 12),
    vehicleCondition: kind === "freight" ? "" : text(body, "vehicleCondition", 60),
    transportNotes: text(body, "transportNotes", 1000),
    originCity,
    originState,
    destCity,
    destState,
    pickupDate,
    deliveryDate,
    ...windows,
    equipment,
    vin,
    year: kind === "freight" ? "" : text(body, "year", 4),
    make: kind === "freight" ? "" : text(body, "make", 40),
    model: kind === "freight" ? "" : text(body, "model", 60),
    commodity: kind === "auto" ? "" : text(body, "commodity", 120),
    rateCents,
    loadedMiles,
    deadheadMiles: whole(body, "deadheadMiles", 20_000),
    truckId,
    driverId,
    status: "booked",
    signoffsJson: "{}",
    ...contactFields(body),
    invoiceId: "",
    testRun: testRunOf(body),
    createdBy: email,
    createdAt: new Date().toISOString(),
  };
  console.info("HaulDirect shipment validated", {collection: LOADS, kind: kind ?? "legacy"});
  try {
    await fsCreate(account, LOADS, fields);
  } catch (error) {
    const status = error instanceof Error ? /^Firestore create failed \((\d+)\)/.exec(error.message)?.[1] : undefined;
    console.warn("HaulDirect shipment Firestore write failed", {collection: LOADS, status: status ?? "unknown"});
    throw new DispatchError(status === "403" || status === "401"
      ? "Firestore denied the shipment write. Check the HaulDirect service account permissions."
      : "Shipment write was not confirmed by Firestore. Refresh Active Loads before retrying.",
      status === "403" || status === "401" ? "firestore_write_denied" : "firestore_write_failed", 503);
  }
  console.info("HaulDirect shipment Firestore write confirmed", {collection: LOADS});
  const leadId = text(body, "leadId", 100);
  if (leadId) await setLeadStatus(account, leadId, "booked");
}

// All load edits run in a transaction so double taps and parallel photo uploads can't overwrite each other.
async function editLoad(
  account: Account,
  user: FleetUser,
  id: string,
  change: (doc: FsDoc) => Record<string, FieldValue>,
) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) invalid("Unknown load.");
  await withTx(account, async (tx) => {
    const doc = await tx.get(LOADS, id);
    if (!doc || (user.role === "driver" && str(doc, "driverId") !== user.driver.id)) {
      throw new DispatchError("That load isn't available.", "not_found", 404);
    }
    tx.patch(LOADS, id, change(doc), doc.updateTime);
  });
}

export async function fleetAction(account: Account, user: FleetUser, body: Record<string, unknown>, origin: string) {
  const action = text(body, "action", 20);
  const id = text(body, "id", 100);

  if (action === "confirmEvidence") {
    const phase = body.phase;
    if (phase !== "pickup" && phase !== "delivery") invalid("Choose the evidence phase.");
    return editLoad(account, user, id, doc => {
      const all = signoffs(doc);
      if (phase === "delivery" && deliveryEvidenceLocked(toLoad(doc).status)) invalid("Delivery sign-off opens once the load is in transit.");
      const current = all[phase];
      const issue = evidenceConfirmationIssue(current, body.photoIds);
      if (issue) throw new DispatchError(issue === "stale" ? "Photo evidence changed. Review the current photos again." : issue === "locked" ? "That sign-off is already signed." : "Save at least one photo before confirming.", issue, issue === "evidence_required" ? 422 : 409);
      if (photoEvidenceConfirmed(current)) return { signoffsJson: JSON.stringify(all) };
      all[phase] = { ...current, photoConfirmedAt: new Date().toISOString(), photoConfirmedBy: user.email };
      return { signoffsJson: JSON.stringify(all) };
    });
  }

  if (action === "advance") {
    const from = text(body, "from", 20) as LoadStatus;
    await editLoad(account, user, id, (doc): Record<string, FieldValue> => {
      const load = toLoad(doc);
      const current = load.status;
      const next = LOAD_STATUSES[LOAD_STATUSES.indexOf(current) + 1];
      if (current !== from || !next) throw new DispatchError("That load already moved on. Refresh.", "stale");
      const missing = missingEvidenceForAdvance(load);
      if (missing) throw new DispatchError(
        missing === "pickup" ? "Save at least one pickup photo and the shipper's signature before marking picked up." : "Save at least one delivery photo and the receiver's signature before marking delivered.",
        "evidence_required", 422,
      );
      return next === "delivered" ? { status: next, deliveredAt: new Date().toISOString() } : { status: next };
    });
    if (from === "in_transit") {
      // The delivery already counted; a billing hiccup must not undo it. The owner can still create or send it by hand.
      await autoSend(account, id, origin).catch((error: unknown) => console.error("auto invoice failed", id, error));
    }
    return;
  }

  requireOwner(user);
  if (action === "createLoad") return createLoad(account, body, user.email);
  if (action === "saveContact") {
    const fields = contactFields(body);
    return editLoad(account, user, id, () => fields);
  }
  if (action === "createInvoice") return void (await ensureInvoice(account, id));
  if (action === "sendInvoice") {
    const channel = body.channel === "sms" ? "sms" : "email";
    return sendInvoice(account, id, channel, origin, body.reminder === true, body.opened === true);
  }
  if (action === "markPaid") return markPaid(account, id);
  if (action === "saveProfile") return saveProfile(account, body, testRunOf(body));
  if (action === "dismissLead") return setLeadStatus(account, id, "dismissed");
  if (action === "assign") {
    const truckId = text(body, "truckId", 100);
    const driverId = text(body, "driverId", 100);
    const load = await fsGet(account, LOADS, id);
    await checkAssignment(account, truckId, driverId, str(load, "truckId"));
    await editLoad(account, user, id, (doc) => {
      if (str(doc, "status") === "delivered") throw new DispatchError("Delivered loads can't be reassigned.", "locked");
      return { truckId, driverId };
    });
    return;
  }
  if (action === "addUnit" || action === "editUnit") {
    const editing = action === "editUnit";
    if (editing && !/^[A-Za-z0-9_-]{1,100}$/.test(id)) invalid("Unknown unit.");
    const existing = editing ? await fsGet(account, UNITS, id) : null;
    if (editing && !existing) throw new DispatchError("That unit isn't on the roster.", "not_found", 404);
    if (existing && body.expectedRevision !== undefined && (typeof body.expectedRevision !== "string" || body.expectedRevision !== existing.updateTime)) throw new DispatchError("Equipment changed. Refresh before editing.", "stale",409);
    const kind = existing ? (str(existing, "kind") === "trailer" ? "trailer" : "truck") : body.kind === "trailer" ? "trailer" : "truck";
    const unitNumber = text(body, "unitNumber", 20);
    if (!unitNumber) invalid("Enter a unit number.");
    const units = await fsList(account, UNITS, 200);
    if (units.some((u) => (!editing || u.id !== id) && str(u, "kind") === kind && str(u, "unitNumber").toLowerCase() === unitNumber.toLowerCase())) invalid("That unit number is already on the roster.");
    const driverId = text(body, "driverId", 100);
    if (driverId && driverId !== OWNER_DRIVER && driverId !== (existing ? str(existing,"driverId") : "") && !(await listDrivers(account)).some(d => d.id === driverId && d.active)) invalid("Choose an active driver.");
    let details: ReturnType<typeof equipmentDetails>;
    try { details = equipmentDetails(body, kind); } catch (e) { invalid(e instanceof Error ? e.message : "Check equipment details."); }
    const fields = { unitNumber, specs: text(body, "specs", 120), driverId, ...details };
    if (existing) {
      await withTx(account, async tx => {
        const doc = await tx.get(UNITS,id);
        if (!doc) throw new DispatchError("That unit isn't on the roster.", "not_found",404);
        tx.patch(UNITS,id,fields,existing.updateTime);
      });
    } else {
      await fsCreate(account, UNITS, { ...fields, kind, status:"available", testRun:testRunOf(body), createdAt:new Date().toISOString() });
    }
    return;
  }
  if (action === "unitStatus") {
    const status = body.status === "maintenance" ? "maintenance" : "available";
    await withTx(account, async (tx) => {
      const doc = await tx.get(UNITS, id);
      if (!doc) throw new DispatchError("That unit isn't on the roster.", "not_found", 404);
      tx.patch(UNITS, id, { status }, doc.updateTime);
    });
    return;
  }
  if (action === "deleteTest") {
    for (const collection of [LOADS, UNITS]) {
      const doc = await fsGet(account, collection, id);
      if (!doc) continue;
      if (str(doc, "testRun") !== "dispatch-preview") throw new DispatchError("Only test records can be deleted.", "forbidden", 403);
      if (collection === LOADS) {
        const all = signoffs(doc);
        const keys = [all.pickup, all.delivery].flatMap((s) => [s.signatureKey, ...s.photos.map((p) => p.key)]);
        await deletePrefix(keys.filter(Boolean));
      }
      await fsDelete(account, collection, id);
    }
    await deleteTestBilling(account, id);
    return;
  }
  invalid("Unknown action.");
}

export async function saveFleetFile(
  account: Account,
  user: FleetUser,
  input: { id: string; phase: Phase; kind: "photo" | "signature"; signerName: string; file: File },
) {
  const { id, phase, kind, file } = input;
  if (file.size > 4_500_000) throw new DispatchError("That photo is too large.", "too_large", 413);
  if (file.type !== (kind === "signature" ? "image/png" : "image/jpeg")) invalid("Unsupported image type.");
  if (kind === "signature" && input.signerName.trim().length < 2) invalid("Enter the signer's name.");
  const guard = (doc: FsDoc) => {
    const all = signoffs(doc);
    const signoff = all[phase];
    if (signoff.signedAt && !(kind === "photo" && canAddEvidencePhoto(signoff))) throw new DispatchError("That sign-off is already signed.", "locked");
    const status = toLoad(doc).status;
    if (phase === "delivery" && deliveryEvidenceLocked(status)) {
      invalid("Delivery sign-off opens once the load is in transit.");
    }
    if (kind === "photo" && photoEvidenceConfirmed(signoff)) throw new DispatchError("The carrier confirmed these photos. Photo evidence is sealed.", "locked");
    if (kind === "photo" && signoff.photos.length >= MAX_PHASE_PHOTOS) invalid("12 photos is the limit.");
    if (kind === "signature" && (!signoff.photos.length || !photoEvidenceConfirmed(signoff))) throw new DispatchError("Confirm photo evidence before collecting the customer signature.", "evidence_required", 422);
    return all;
  };
  const doc = /^[A-Za-z0-9_-]{1,100}$/.test(id) ? await fsGet(account, LOADS, id) : null;
  if (!doc || (user.role === "driver" && str(doc, "driverId") !== user.driver.id)) {
    throw new DispatchError("That load isn't available.", "not_found", 404);
  }
  guard(doc);
  const fileId = crypto.randomUUID();
  const key = `fleet/${id}/${phase}/${fileId}.${kind === "signature" ? "png" : "jpg"}`;
  await putFile(key, await file.arrayBuffer(), file.type);
  const at = new Date().toISOString();
  await editLoad(account, user, id, (fresh) => {
    const all = guard(fresh);
    all[phase] =
      kind === "signature"
        ? { ...all[phase], signerName: input.signerName.trim().slice(0, 80), signedAt: at, signatureKey: key }
        : { ...all[phase], photos: [...all[phase].photos, { id: fileId, key, by: user.email, at }] };
    return { signoffsJson: JSON.stringify(all) };
  });
}

// Returns the key only when the caller may see this load and the key belongs to it.
export async function fleetFileKey(account: Account, user: FleetUser, id: string, key: string): Promise<string | null> {
  const doc = /^[A-Za-z0-9_-]{1,100}$/.test(id) ? await fsGet(account, LOADS, id) : null;
  if (!doc || (user.role === "driver" && str(doc, "driverId") !== user.driver.id)) return null;
  const all = signoffs(doc);
  const keys = [all.pickup, all.delivery].flatMap((s) => [s.signatureKey, ...s.photos.map((p) => p.key)]);
  return key && keys.includes(key) ? key : null;
}

// The PDF is rendered from the same private evidence as the operational shipment.
// No document write, public URL, or test shipment is created by this read.
export async function fleetDocumentLoad(account: Account, user: FleetUser, id: string, phase: Phase) {
  const doc = /^[A-Za-z0-9_-]{1,100}$/.test(id) ? await fsGet(account, LOADS, id) : null;
  if (!doc || (user.role === "driver" && str(doc, "driverId") !== user.driver.id))
    throw new DispatchError("That load isn't available.", "not_found", 404);
  const load = toLoad(doc);
  if (!fleetDocumentReady(load, phase))
    throw new DispatchError("Complete and sign the required evidence before opening this document.", "document_locked", 409);
  return load;
}
