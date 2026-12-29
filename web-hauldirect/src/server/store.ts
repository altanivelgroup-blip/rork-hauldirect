
import { FIREBASE_PROJECT_ID } from "@/lib/transport-request";
import { IDENTITY_SCOPE, serviceAccessToken } from "@/server/firebase";
import { serviceAccount } from "@/server/firebase";

// Generic Firestore REST and file storage. Every HaulDirect read and write goes through here;
// browsers never talk to Firestore. Capacity changes use a transaction so two confirms can't take the last slot.

type Account = NonNullable<ReturnType<typeof serviceAccount>>;

export type FieldValue = string | number | boolean | null;
export type FsDoc = { id: string; updateTime: string; fields: Record<string, FieldValue> };

type FsWire =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null };

const documentsUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

function docName(collection: string, id: string): string {
  return `projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${collection}/${id}`;
}

function toWire(value: FieldValue): FsWire {
  if (value === null) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  return { stringValue: value };
}

function fromWire(value: unknown): FieldValue {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.stringValue === "string") return v.stringValue;
  if (typeof v.integerValue === "string") return Number(v.integerValue);
  if (typeof v.doubleValue === "number") return v.doubleValue;
  if (typeof v.booleanValue === "boolean") return v.booleanValue;
  if (typeof v.timestampValue === "string") return v.timestampValue;
  if ("nullValue" in v) return null;
  return null;
}

function encodeFields(fields: Record<string, FieldValue>): Record<string, FsWire> {
  const out: Record<string, FsWire> = {};
  for (const [key, value] of Object.entries(fields)) out[key] = toWire(value);
  return out;
}

function decodeDoc(doc: { name: string; fields?: Record<string, unknown>; updateTime?: string }): FsDoc {
  const fields: Record<string, FieldValue> = {};
  for (const [key, value] of Object.entries(doc.fields ?? {})) fields[key] = fromWire(value);
  return { id: doc.name.split("/").pop() ?? "", updateTime: doc.updateTime ?? "", fields };
}

async function authHeaders(account: Account): Promise<HeadersInit> {
  const token = await serviceAccessToken(account);
  return { authorization: `Bearer ${token}`, "content-type": "application/json" };
}

export function str(doc: FsDoc | null, key: string): string {
  const value = doc?.fields[key];
  return typeof value === "string" ? value : value === null || value === undefined ? "" : String(value);
}

export function num(doc: FsDoc | null, key: string): number {
  const value = doc?.fields[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function flag(doc: FsDoc | null, key: string): boolean {
  return doc?.fields[key] === true;
}

export async function fsGet(account: Account, collection: string, id: string, transaction?: string): Promise<FsDoc | null> {
  const headers = await authHeaders(account);
  const tx = transaction ? `?transaction=${encodeURIComponent(transaction)}` : "";
  const response = await fetch(`${documentsUrl}/${collection}/${encodeURIComponent(id)}${tx}`, { headers });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Firestore read failed (${response.status}): ${await response.text()}`);
  return decodeDoc((await response.json()) as { name: string; fields?: Record<string, unknown>; updateTime?: string });
}

export async function fsQueryEqual(
  account: Account,
  collection: string,
  field: string,
  value: string,
  limit = 200,
  transaction?: string,
): Promise<FsDoc[]> {
  const headers = await authHeaders(account);
  const response = await fetch(`${documentsUrl}:runQuery`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      ...(transaction ? { transaction } : {}),
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: { fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value: { stringValue: value } } },
        limit,
      },
    }),
  });
  if (!response.ok) throw new Error(`Firestore query failed (${response.status}): ${await response.text()}`);
  const rows = (await response.json()) as Array<{ document?: { name: string; fields?: Record<string, unknown>; updateTime?: string } }>;
  return rows.filter((row) => row.document).map((row) => decodeDoc(row.document!));
}

export async function fsList(account: Account, collection: string, limit = 200): Promise<FsDoc[]> {
  const headers = await authHeaders(account);
  const response = await fetch(`${documentsUrl}:runQuery`, {
    method: "POST",
    headers,
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: collection }], limit } }),
  });
  if (!response.ok) throw new Error(`Firestore list failed (${response.status}): ${await response.text()}`);
  const rows = (await response.json()) as Array<{ document?: { name: string; fields?: Record<string, unknown>; updateTime?: string } }>;
  return rows.filter((row) => row.document).map((row) => decodeDoc(row.document!));
}

export async function fsCreate(account: Account, collection: string, fields: Record<string, FieldValue>): Promise<FsDoc> {
  const headers = await authHeaders(account);
  const response = await fetch(`${documentsUrl}/${collection}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ fields: encodeFields(fields) }),
  });
  if (!response.ok) throw new Error(`Firestore create failed (${response.status}): ${await response.text()}`);
  return decodeDoc((await response.json()) as { name: string; fields?: Record<string, unknown>; updateTime?: string });
}

// Inserts or updates only the named fields. Pass updateTime to fail if the document changed.
export async function fsPatch(
  account: Account,
  collection: string,
  id: string,
  fields: Record<string, FieldValue>,
  updateTime?: string,
): Promise<{ ok: true; updateTime: string } | { ok: false }> {
  const headers = await authHeaders(account);
  const params = new URLSearchParams();
  for (const key of Object.keys(fields)) params.append("updateMask.fieldPaths", key);
  if (updateTime) params.set("currentDocument.updateTime", updateTime);
  const response = await fetch(`${documentsUrl}/${collection}/${encodeURIComponent(id)}?${params}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ fields: encodeFields(fields) }),
  });
  if (response.status === 400 || response.status === 409 || response.status === 412) {
    const text = await response.text();
    if (/FAILED_PRECONDITION|ABORTED|NOT_FOUND|precondition/i.test(text)) return { ok: false };
    throw new Error(`Firestore update failed (${response.status}): ${text}`);
  }
  if (!response.ok) throw new Error(`Firestore update failed (${response.status}): ${await response.text()}`);
  const doc = (await response.json()) as { updateTime?: string };
  return { ok: true, updateTime: doc.updateTime ?? "" };
}

export async function fsDelete(account: Account, collection: string, id: string): Promise<void> {
  const headers = await authHeaders(account);
  const response = await fetch(`${documentsUrl}/${collection}/${encodeURIComponent(id)}`, { method: "DELETE", headers });
  if (response.status === 404) return;
  if (!response.ok) throw new Error(`Firestore delete failed (${response.status}): ${await response.text()}`);
}

type StagedWrite = {
  collection: string;
  id: string;
  fields: Record<string, FieldValue>;
  updateTime?: string;
  create?: boolean;
};

export type Tx = {
  get: (collection: string, id: string) => Promise<FsDoc | null>;
  queryEqual: (collection: string, field: string, value: string, limit?: number) => Promise<FsDoc[]>;
  patch: (collection: string, id: string, fields: Record<string, FieldValue>, updateTime: string) => void;
  create: (collection: string, id: string, fields: Record<string, FieldValue>) => void;
};

// Reads happen immediately against the transaction. Writes are committed together at the end.
// Callers must finish reading before they stage writes.
export async function withTx<T>(account: Account, run: (tx: Tx) => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    const headers = await authHeaders(account);
    const begun = await fetch(`${documentsUrl}:beginTransaction`, {
      method: "POST",
      headers,
      body: JSON.stringify({ options: { readWrite: {} } }),
    });
    if (!begun.ok) throw new Error(`Firestore transaction failed (${begun.status}): ${await begun.text()}`);
    const { transaction } = (await begun.json()) as { transaction: string };
    const writes: StagedWrite[] = [];
    const tx: Tx = {
      get: (collection, id) => fsGet(account, collection, id, transaction),
      queryEqual: (collection, field, value, limit) => fsQueryEqual(account, collection, field, value, limit, transaction),
      patch: (collection, id, fields, updateTime) => writes.push({ collection, id, fields, updateTime }),
      create: (collection, id, fields) => writes.push({ collection, id, fields, create: true }),
    };
    try {
      const value = await run(tx);
      if (writes.length === 0) {
        await rollback(headers, transaction);
        return value;
      }
      const committed = await fetch(`${documentsUrl}:commit`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          transaction,
          writes: writes.map((write) => ({
            update: { name: docName(write.collection, write.id), fields: encodeFields(write.fields) },
            ...(write.create ? {} : { updateMask: { fieldPaths: Object.keys(write.fields) } }),
            currentDocument: write.create ? { exists: false } : { updateTime: write.updateTime },
          })),
        }),
      });
      if (committed.ok) return value;
      const text = await committed.text();
      if (committed.status === 409 || /ABORTED|FAILED_PRECONDITION/i.test(text)) {
        lastError = new Error(text);
        continue;
      }
      throw new Error(`Firestore commit failed (${committed.status}): ${text}`);
    } catch (error) {
      await rollback(headers, transaction);
      throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Firestore transaction failed");
}

async function rollback(headers: HeadersInit, transaction: string): Promise<void> {
  await fetch(`${documentsUrl}:rollback`, {
    method: "POST",
    headers,
    body: JSON.stringify({ transaction }),
  }).catch(() => undefined);
}

// Thrown inside a transaction when the business rule fails. Not retried.
export class DispatchAbort extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status = 409,
  ) {
    super(message);
  }
}

// The only permitted storage target is the HaulDirect bucket. Preserve existing object keys.
// Firebase client rules remain closed: the server uses a scoped Google OAuth access token.
const STORAGE_BUCKET = "hauldirect-16e5a.firebasestorage.app";
const STORAGE_SCOPE = "https://www.googleapis.com/auth/devstorage.read_write";
const objectRoot = `https://storage.googleapis.com/storage/v1/b/${STORAGE_BUCKET}/o`;
const uploadRoot = `https://storage.googleapis.com/upload/storage/v1/b/${STORAGE_BUCKET}/o`;

async function storageHeaders(): Promise<Headers> {
  const account = serviceAccount();
  if (!account) throw new DispatchAbort("File storage isn't connected yet.", "no_files", 503);
  return new Headers({ authorization: `Bearer ${await serviceAccessToken(account, STORAGE_SCOPE)}` });
}

function objectUrl(key: string): string {
  if (!key) throw new Error("Invalid storage object key");
  return `${objectRoot}/${encodeURIComponent(key)}`;
}

function storageError(response: Response): never {
  // Do not log backend response bodies, tokens, or file URLs.
  throw new DispatchAbort(`File storage request failed (${response.status}).`, "file_storage_error", 503);
}

export async function putFile(key: string, bytes: ArrayBuffer, contentType: string): Promise<void> {
  if (!key) throw new Error("Invalid storage object key");
  const headers = await storageHeaders();
  headers.set("content-type", contentType);
  const params = new URLSearchParams({ uploadType: "media", name: key });
  const response = await fetch(`${uploadRoot}?${params}`, {
    method: "POST", headers, body: bytes, redirect: "error",
  });
  if (!response.ok) storageError(response);
}

export async function getFile(key: string): Promise<{ bytes: ArrayBuffer; contentType: string } | null> {
  const response = await fetch(`${objectUrl(key)}?alt=media`, { headers: await storageHeaders(), redirect: "error" });
  if (response.status === 404) return null;
  if (!response.ok) storageError(response);
  return { bytes: await response.arrayBuffer(), contentType: response.headers.get("content-type") ?? "application/octet-stream" };
}

export async function deletePrefix(keys: string[]): Promise<void> {
  if (!keys.length) return;
  const headers = await storageHeaders();
  for (const key of new Set(keys)) {
    const response = await fetch(objectUrl(key), { method: "DELETE", headers, redirect: "error" });
    if (response.status !== 404 && !response.ok) storageError(response);
  }
}

// Creates a Firebase Email/Password user with the web API key. If the email already exists, the driver
// profile can still be saved and they sign in with the password they already have.
export async function createAuthUser(
  apiKey: string,
  email: string,
  password: string,
): Promise<{ uid: string; created: boolean; passwordSet: boolean }> {
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: false }),
  });
  const json = (await response.json()) as { localId?: string; error?: { message?: string } };
  if (response.ok && json.localId) return { uid: json.localId, created: true, passwordSet: true };
  if (json.error?.message?.includes("EMAIL_EXISTS")) {
    return { uid: "", created: false, passwordSet: false };
  }
  throw new Error(json.error?.message ?? `Could not create the sign-in (${response.status})`);
}

export async function deleteAuthUser(account: Account, email: string): Promise<void> {
  const token = await serviceAccessToken(account, IDENTITY_SCOPE);
  const lookup = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/accounts:lookup`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ email: [email] }),
  });
  if (!lookup.ok) return;
  const found = (await lookup.json()) as { users?: Array<{ localId?: string }> };
  const localId = found.users?.[0]?.localId;
  if (!localId) return;
  await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/accounts:delete`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ localId }),
  });
}

// Most recent messages within ONE server-derived assignment thread. No composite index
// or broad collection scan; messages are separate immutable documents.
export async function fsListLatestThreadMessages(account: Account, threadId: string, limit = 100): Promise<FsDoc[]> {
  if (!/^[0-9a-f]{64}$/.test(threadId) || !Number.isInteger(limit) || limit<1 || limit>100) throw new Error("Invalid message thread.");
  const headers=await authHeaders(account);
  const response=await fetch(`${documentsUrl}/fleetMessageThreads/${threadId}:runQuery`,{method:"POST",headers,body:JSON.stringify({
    structuredQuery:{from:[{collectionId:"messages"}],orderBy:[{field:{fieldPath:"createdAt"},direction:"DESCENDING"}],limit},
  })});
  if(!response.ok)throw new Error("Could not read shipment messages.");
  const rows=await response.json() as Array<{document?:{name:string;fields?:Record<string,unknown>;updateTime?:string}}>;
  return rows.filter(row=>row.document).map(row=>decodeDoc(row.document!));
}

// Phase 4 private pilot evidence: refuse replacement even on a UUID collision.
// A generation precondition protects the immutable file independently of the
// transactional shipment metadata. No public download URL is generated.
export async function putFileIfAbsent(key: string, bytes: ArrayBuffer, contentType: string): Promise<void> {
  if (!/^fleet\/[A-Za-z0-9_-]{1,128}\/(pickup|delivery)\/[A-Za-z0-9_-]+\.(jpg|png)$/.test(key)) throw new Error("Invalid pilot evidence key");
  const headers = await storageHeaders();
  headers.set("content-type", contentType);
  const params = new URLSearchParams({ uploadType: "media", name: key, ifGenerationMatch: "0" });
  const response = await fetch(`${uploadRoot}?${params}`, {
    method: "POST", headers, body: bytes, redirect: "error",
  });
  if (!response.ok) storageError(response);
}
