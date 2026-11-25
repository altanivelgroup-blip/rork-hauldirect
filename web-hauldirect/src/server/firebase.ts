import { env } from "cloudflare:workers";

import { FIREBASE_PROJECT_ID } from "@/lib/transport-request";
import type { PublicConfig, TransportRequestRecord } from "@/lib/transport-request";

// Server-only access to the HaulDirect Firebase project (hauldirect-16e5a).
// Firestore stays closed to browsers (rules deny every client read and write); this server writes and reads
// it over the Firestore REST API with the project's service account, and checks operators' Firebase ID tokens.

const COLLECTION = "transportRequests";

type ServiceAccount = { client_email: string; private_key: string; project_id: string };

function readEnv(name: "FIREBASE_SERVICE_ACCOUNT" | "FIREBASE_WEB_API_KEY" | "HD_OPERATOR_EMAILS"): string {
  const value = (env as unknown as Record<string, unknown>)[name];
  return typeof value === "string" ? value.trim() : "";
}

let cachedAccount: { raw: string; account: ServiceAccount | null } | null = null;

// The service account, only when it is valid JSON for this exact project. Any other project is refused.
export function serviceAccount(): ServiceAccount | null {
  const raw = readEnv("FIREBASE_SERVICE_ACCOUNT");
  if (cachedAccount?.raw === raw) return cachedAccount.account;
  let account: ServiceAccount | null = null;
  if (raw !== "") {
    try {
      const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
      if (
        typeof parsed.client_email === "string" &&
        typeof parsed.private_key === "string" &&
        parsed.project_id === FIREBASE_PROJECT_ID
      ) {
        account = { client_email: parsed.client_email, private_key: parsed.private_key, project_id: parsed.project_id };
      } else {
        console.warn("FIREBASE_SERVICE_ACCOUNT is not a service account for", FIREBASE_PROJECT_ID);
      }
    } catch {
      console.warn("FIREBASE_SERVICE_ACCOUNT is not valid JSON");
    }
  }
  cachedAccount = { raw, account };
  return account;
}

export function publicConfig(): PublicConfig {
  const apiKey = readEnv("FIREBASE_WEB_API_KEY");
  return {
    mode: serviceAccount() ? "live" : "demo",
    firebase:
      apiKey === ""
        ? null
        : { apiKey, authDomain: `${FIREBASE_PROJECT_ID}.firebaseapp.com`, projectId: FIREBASE_PROJECT_ID },
  };
}

export function operatorEmails(): Set<string> {
  return new Set(
    readEnv("HD_OPERATOR_EMAILS")
      .split(/[,\s]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e !== ""),
  );
}

// ---------- base64url + PEM helpers ----------

function base64UrlEncode(data: ArrayBuffer | Uint8Array | string): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(input.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function pemToDer(pem: string): ArrayBuffer {
  const body = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

// ---------- Google OAuth access token (service account JWT) ----------

let cachedToken: { email: string; token: string; expiresAt: number } | null = null;

async function accessToken(account: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.email === account.client_email && cachedToken.expiresAt - 60 > now) {
    return cachedToken.token;
  }
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64UrlEncode(
    JSON.stringify({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/datastore",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(account.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${claims}`));
  const assertion = `${header}.${claims}.${base64UrlEncode(signature)}`;

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!response.ok) {
    throw new Error(`Google token exchange failed (${response.status}): ${await response.text()}`);
  }
  const json = (await response.json()) as { access_token: string; expires_in: number };
  cachedToken = { email: account.client_email, token: json.access_token, expiresAt: now + json.expires_in };
  return json.access_token;
}

// ---------- Firestore REST ----------

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { timestampValue: string }
  | { nullValue: null }
  | { booleanValue: boolean };

function toValue(value: string | number | null | Date): FirestoreValue {
  if (value === null) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === "number") return { integerValue: String(Math.trunc(value)) };
  return { stringValue: value };
}

function fromValue(value: unknown): string | number | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.stringValue === "string") return v.stringValue;
  if (typeof v.integerValue === "string") return Number(v.integerValue);
  if (typeof v.doubleValue === "number") return v.doubleValue;
  if (typeof v.timestampValue === "string") return v.timestampValue;
  return null;
}

const documentsUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

export type NewTransportRequest = Omit<TransportRequestRecord, "id" | "createdAt">;

export async function createTransportRequest(account: ServiceAccount, data: NewTransportRequest): Promise<string> {
  const token = await accessToken(account);
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, value] of Object.entries(data)) fields[key] = toValue(value);
  fields.createdAt = toValue(new Date());
  fields.source = toValue("web-request-form");

  const response = await fetch(`${documentsUrl}/${COLLECTION}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (!response.ok) {
    throw new Error(`Firestore write failed (${response.status}): ${await response.text()}`);
  }
  const doc = (await response.json()) as { name: string };
  return doc.name.split("/").pop() ?? "";
}

export async function listTransportRequests(account: ServiceAccount, limit = 200): Promise<TransportRequestRecord[]> {
  const token = await accessToken(account);
  const response = await fetch(`${documentsUrl}:runQuery`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: COLLECTION }],
        orderBy: [{ field: { fieldPath: "createdAt" }, direction: "DESCENDING" }],
        limit,
      },
    }),
  });
  if (!response.ok) {
    throw new Error(`Firestore query failed (${response.status}): ${await response.text()}`);
  }
  const rows = (await response.json()) as Array<{ document?: { name: string; fields: Record<string, unknown> } }>;
  return rows
    .filter((row) => row.document)
    .map((row) => {
      const f = row.document!.fields;
      const s = (k: string) => {
        const v = fromValue(f[k]);
        return typeof v === "string" ? v : v === null ? "" : String(v);
      };
      const n = (k: string) => (typeof fromValue(f[k]) === "number" ? (fromValue(f[k]) as number) : Number(s(k)) || 0);
      const nullable = (k: string) => (s(k) === "" ? null : s(k));
      return {
        id: row.document!.name.split("/").pop() ?? "",
        reference: s("reference"),
        status: s("status") || "new",
        vehicleYear: n("vehicleYear"),
        vehicleMake: s("vehicleMake"),
        vehicleModel: s("vehicleModel"),
        vin: nullable("vin"),
        pickupZip: s("pickupZip"),
        pickupPlace: nullable("pickupPlace"),
        deliveryZip: s("deliveryZip"),
        deliveryPlace: nullable("deliveryPlace"),
        pickupDate: s("pickupDate"),
        contactName: s("contactName"),
        contactPhone: s("contactPhone"),
        contactEmail: s("contactEmail"),
        createdAt: s("createdAt"),
      };
    });
}

// ---------- Firebase ID token verification (operators) ----------

type Jwk = JsonWebKey & { kid: string };
let cachedJwks: { keys: Jwk[]; expiresAt: number } | null = null;

async function securetokenKeys(): Promise<Jwk[]> {
  if (cachedJwks && cachedJwks.expiresAt > Date.now()) return cachedJwks.keys;
  const response = await fetch(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
  );
  if (!response.ok) throw new Error(`Could not load Firebase signing keys (${response.status})`);
  const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get("cache-control") ?? "")?.[1] ?? 3600);
  const json = (await response.json()) as { keys: Jwk[] };
  cachedJwks = { keys: json.keys, expiresAt: Date.now() + maxAge * 1000 };
  return json.keys;
}

export type VerifiedOperator = { uid: string; email: string };

// Returns the signed-in Firebase user of hauldirect-16e5a, or null when the token is missing, forged or expired.
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedOperator | null> {
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts as [string, string, string];
  let header: { alg?: string; kid?: string };
  let payload: { aud?: string; iss?: string; exp?: number; iat?: number; sub?: string; email?: string };
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64)));
    payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64)));
  } catch {
    return null;
  }
  if (header.alg !== "RS256" || !header.kid) return null;

  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) return null;
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
  if (typeof payload.exp !== "number" || payload.exp < now) return null;
  if (typeof payload.iat !== "number" || payload.iat > now + 300) return null;
  if (!payload.sub || !payload.email) return null;

  const jwk = (await securetokenKeys()).find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, [
    "verify",
  ]);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    base64UrlDecode(signatureB64),
    new TextEncoder().encode(`${headerB64}.${payloadB64}`),
  );
  return valid ? { uid: payload.sub, email: payload.email.toLowerCase() } : null;
}
