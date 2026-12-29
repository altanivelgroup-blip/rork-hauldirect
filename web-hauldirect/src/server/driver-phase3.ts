// Phase 3 native driver pilot. Standalone read-only handler: the existing
// owner dashboard, legacy board, assignment, evidence and SOS routes are unchanged.
import { LOAD_STATUSES, OWNER_DRIVER } from "@/lib/fleet";
import { FIREBASE_PROJECT_ID } from "@/lib/transport-request";
import { checkFirebaseIdToken, operatorEmails, serviceAccount } from "@/server/firebase";
import { noStoreJson } from "@/server/operator-auth";
import { flag, str, fsGet, fsQueryEqual } from "@/server/store";
import type { FsDoc } from "@/server/store";
import type { LoadStatus, Phase } from "@/lib/fleet";

const TEST_RUN = "dispatch-preview";
const validId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const normalize = (v: unknown) => typeof v === "string" ? v.trim().toLowerCase() : "";
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const limited = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";
type PilotSettings = { uids: Set<string>; loadIds: string[] };

function idList(raw: string | undefined, max: number): string[] | null {
  const entries = (raw ?? "").split(",").map(s => s.trim()).filter(Boolean);
  return entries.length && entries.length <= max && entries.every(validId) && new Set(entries).size === entries.length ? entries : null;
}

/** Even a mistakenly configured production deployment may never enable the pilot. */
export function phase3Settings(env: NodeJS.ProcessEnv): PilotSettings | null {
  if (env.VERCEL_ENV !== "preview" || env.HD_DRIVER_PHASE3_ENABLED !== "1") return null;
  const uids = idList(env.HD_DRIVER_PHASE3_TEST_UIDS, 5);
  const loadIds = idList(env.HD_DRIVER_PHASE3_TEST_LOAD_IDS, 20);
  return uids && loadIds ? { uids: new Set(uids), loadIds } : null;
}

export interface Phase3Driver { id: string; uid: string; email: string; name: string; active: true }
export interface Phase3Evidence { photoCount: number; signatureRecorded: boolean; complete: boolean }
export interface Phase3Assignment {
  id: string; driverId: string; reference: string; status: LoadStatus;
  cargo: string; shipmentKind: "auto" | "freight" | "legacy";
  originCity: string; originState: string; destCity: string; destState: string;
  pickupDate: string; deliveryDate: string;
  pickup: Phase3Evidence; delivery: Phase3Evidence;
}

export function phase3DriverProfile(docs: FsDoc[], uid: string, email: string): Phase3Driver | null {
  // A UID with multiple results is ambiguous, even if just one result is active.
  if (!validId(uid) || !normalize(email) || docs.length !== 1) return null;
  const doc = docs[0];
  const name = limited(doc.fields.name, 120);
  if (!validId(doc.id) || doc.id === OWNER_DRIVER || str(doc, "firebaseUid") !== uid ||
      !flag(doc, "active") || str(doc, "testRun") !== TEST_RUN || !name.startsWith("TEST") ||
      normalize(doc.fields.email) !== normalize(email) || normalize(doc.fields.emailLower) !== normalize(email)) return null;
  return { id: doc.id, uid, email: normalize(email), name, active: true };
}

function evidenceSummary(doc: FsDoc, phase: Phase): Phase3Evidence {
  const empty = { photoCount: 0, signatureRecorded: false, complete: false };
  try {
    const raw: unknown = JSON.parse(str(doc, "signoffsJson") || "{}");
    if (!object(raw) || !object(raw[phase])) return empty;
    const signoff = raw[phase];
    const prefix = `fleet/${doc.id}/${phase}/`;
    const validKey = (v: unknown, ext: string) => typeof v === "string" && v.startsWith(prefix) &&
      /^[A-Za-z0-9_-]+$/.test(v.slice(prefix.length, -ext.length)) && v.endsWith(ext);
    const photoCount = Array.isArray(signoff.photos) ?
      new Set(signoff.photos.filter(p => object(p) && validKey(p.key, ".jpg")).map(p => p.key)).size : 0;
    const signatureRecorded = !!limited(signoff.signerName, 80) && typeof signoff.signedAt === "string" &&
      Number.isFinite(Date.parse(signoff.signedAt)) && validKey(signoff.signatureKey, ".png");
    return { photoCount, signatureRecorded, complete: photoCount > 0 && signatureRecorded };
  } catch { return empty; }
}

export function phase3Assignment(doc: FsDoc | null, driver: Phase3Driver, operators: Set<string>, allowedIds: readonly string[]): Phase3Assignment | null {
  if (!doc || !validId(doc.id) || !allowedIds.includes(doc.id) || doc.fields.driverId !== driver.id ||
      doc.fields.driverId === OWNER_DRIVER || doc.fields.testRun !== TEST_RUN ||
      !operators.has(normalize(doc.fields.createdBy))) return null;
  const s = (k: string, n = 120) => limited(doc.fields[k], n);
  const status = LOAD_STATUSES.find(v => v === doc.fields.status);
  if (!status || !s("reference") || !s("originCity") || !s("destCity")) return null;
  const shipmentKind = doc.fields.shipmentKind === "auto" ? "auto" : doc.fields.shipmentKind === "freight" ? "freight" : "legacy";
  const vehicle = [s("year", 4), s("make", 40), s("model", 60)].filter(Boolean).join(" ");
  const cargo = shipmentKind === "freight" ? s("commodity") : shipmentKind === "auto" ? vehicle : vehicle || s("commodity");
  return { id: doc.id, driverId: driver.id, reference: s("reference"), status, shipmentKind, cargo,
    originCity:s("originCity",60), originState:s("originState",2), destCity:s("destCity",60), destState:s("destState",2),
    pickupDate:s("pickupDate",10), deliveryDate:s("deliveryDate",10), pickup:evidenceSummary(doc,"pickup"), delivery:evidenceSummary(doc,"delivery") };
}

const deny = (status: number, code: string) => noStoreJson({ok:false,code},status);

/** GET only, with explicit fixture UID and load ID opt-in. No writes, no broad
 * fleet list, no owner fallback and no raw storage keys or contact/billing data. */
export async function handleDriverPhase3(request: Request, env: NodeJS.ProcessEnv = process.env): Promise<Response> {
  if (request.method !== "GET") return deny(405,"method_not_allowed");
  const settings = phase3Settings(env);
  if (!settings) return deny(404,"pilot_disabled");
  if (new URL(request.url).search) return deny(400,"invalid_request"); // no caller-supplied driver/assignment IDs
  const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return deny(401,"signed_out");
  try {
    const checked = await checkFirebaseIdToken(token);
    if (!checked.ok) return deny(401,"session_expired");
    const {uid,email} = checked.operator;
    const operators = operatorEmails();
    if (!settings.uids.has(uid) || !operators.size || operators.has(normalize(email))) return deny(403,"not_pilot_driver");
    const account = serviceAccount();
    if (!account || account.project_id !== FIREBASE_PROJECT_ID) return deny(503,"pilot_not_connected");
    const readDriver = async () => phase3DriverProfile(await fsQueryEqual(account,"drivers","firebaseUid",uid,2),uid,email);
    const driver = await readDriver();
    if (!driver) return deny(403,"not_pilot_driver");
    // Explicitly allowed load IDs only, then check assigned driver and test marker.
    const docs = await Promise.all(settings.loadIds.map(id=>fsGet(account,"fleetLoads",id)));
    const assignments = docs.map(d=>phase3Assignment(d,driver,operators,settings.loadIds))
      .filter((d): d is Phase3Assignment=>d!==null);
    // Refresh visible candidates and identity before returning, so a changed
    // assignment or deactivation observed during the read is held.
    const current = await readDriver();
    if (!current || current.id !== driver.id) return deny(403,"not_pilot_driver");
    const refreshed = await Promise.all(assignments.map(a=>fsGet(account,"fleetLoads",a.id)));
    const result = refreshed.map(d=>phase3Assignment(d,current,operators,settings.loadIds))
      .filter((d): d is Phase3Assignment=>d!==null)
      .sort((a,b)=>a.pickupDate.localeCompare(b.pickupDate)||a.id.localeCompare(b.id));
    return noStoreJson({ok:true,version:1,mode:"phase3_read_only",projectId:FIREBASE_PROJECT_ID,driver:current,assignments:result});
  } catch {
    // Do not forward Firestore body, credentials, or unrelated record details.
    return deny(503,"pilot_unavailable");
  }
}
