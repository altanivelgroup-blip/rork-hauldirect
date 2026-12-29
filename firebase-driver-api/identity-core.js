"use strict";

// The new identity-only API deliberately does not import, proxy or modify
// HaulDirect Operator, Vercel, the existing fleet APIs, rules or evidence data.
const PROJECT = "hauldirect-16e5a";
const ISSUER = "https://securetoken.google.com/" + PROJECT;
const TEST_RUN = "dispatch-preview";
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const emailOf = (value) => typeof value === "string" ? value.trim().toLowerCase() : "";
const isId = (value) => typeof value === "string" && ID.test(value);
function parseIds(value) {
  if (typeof value !== "string") return null;
  const items = value.split(",").map(s => s.trim()).filter(Boolean);
  if (!items.length || items.length > 5 || !items.every(isId) || new Set(items).size !== items.length) return null;
  return new Set(items);
}
function runtimeProject(env) {
  const declared = [env.GCLOUD_PROJECT, env.GOOGLE_CLOUD_PROJECT, env.GCP_PROJECT].filter(Boolean);
  if (env.FIREBASE_CONFIG) {
    try {
      const {projectId} = JSON.parse(env.FIREBASE_CONFIG);
      if (typeof projectId !== "string" || !projectId) return null;
      declared.push(projectId);
    } catch { return null; }
  }
  return declared.length && declared.every(p => p === PROJECT) ? PROJECT : null;
}
function settings(env) {
  if (runtimeProject(env) !== PROJECT || env.HD_DRIVER_IDENTITY_ENABLED !== "1") return null;
  const allowed = parseIds(env.HD_DRIVER_IDENTITY_TEST_UIDS);
  const excluded = parseIds(env.HD_DRIVER_IDENTITY_EXCLUDED_UIDS);
  if (!allowed || !excluded || [...allowed].some(uid => excluded.has(uid))) return null;
  return {allowed, excluded};
}
function profile(rows, uid, email) {
  if (!Array.isArray(rows) || rows.length !== 1 || !isId(uid) || !email) return null;
  const row = rows[0];
  const data = row && row.data;
  if (!data || !isId(row.id) || row.id === "owner" || data.firebaseUid !== uid ||
      data.active !== true || data.testRun !== TEST_RUN || typeof data.name !== "string" ||
      !data.name.startsWith("TEST") || !data.name.trim() || data.name.length > 120 ||
      emailOf(data.email) !== email || emailOf(data.emailLower) !== email) return null;
  return { id:row.id, uid, email, name:data.name, active:true };
}
const denied = (status,code) => ({status, body:{ok:false,code}});
const authFailures = new Set([
  "auth/invalid-id-token", "auth/id-token-expired", "auth/id-token-revoked",
  "auth/argument-error", "auth/user-disabled", "auth/user-not-found"
]);

async function handleIdentity(request, deps, env) {
  if (request.method !== "GET") return denied(405,"method_not_allowed");
  const config = settings(env);
  if (!config) return denied(404,"identity_pilot_disabled");
  if (request.hasQuery) return denied(400,"invalid_request");
  const header = request.authorization;
  if (typeof header !== "string" || header.length > 8192) return denied(401,"signed_out");
  const token = /^Bearer ([^\s]+)$/i.exec(header)?.[1];
  if (!token) return denied(401,"signed_out");
  let claim;
  try { claim = await deps.verify(token); }
  catch (error) {
    return authFailures.has(error?.code) ? denied(401,"session_expired") : denied(503,"identity_unavailable");
  }
  const uid = claim?.uid;
  const email = emailOf(claim?.email);
  if (!isId(uid) || !email || claim.sub !== uid || claim.aud !== PROJECT || claim.iss !== ISSUER) return denied(401,"session_expired");
  if (!config.allowed.has(uid) || config.excluded.has(uid)) return denied(403,"not_pilot_driver");
  try {
    const driver = profile(await deps.findDrivers(uid),uid,email);
    if (!driver) return denied(403,"not_pilot_driver");
    // Re-read the exact identity before returning, withholding stale/deactivated
    // or ambiguous profiles. No records are written and no assignments exposed.
    const current = profile(await deps.findDrivers(uid),uid,email);
    if (!current || current.id !== driver.id) return denied(403,"not_pilot_driver");
    return {status:200,body:{ok:true,version:1,mode:"identity_only_pilot",projectId:PROJECT,role:"driver",driver:current,operationsEnabled:false}};
  } catch { return denied(503,"identity_unavailable"); }
}
module.exports = {PROJECT,ISSUER,settings,profile,handleIdentity};
