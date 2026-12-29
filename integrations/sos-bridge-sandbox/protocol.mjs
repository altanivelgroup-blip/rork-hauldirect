// HaulDirect <-> Veloz SOS bridge protocol v1, SIMULATION ONLY.
// This file is intentionally identical in both integration branches.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const MODE = 'simulation';
export const PATHS = Object.freeze({ submit: '/v1/sandbox/incidents', status: '/v1/sandbox/status' });
export const PARTNER = 'hauldirect-sandbox';
export const MAX_BODY_BYTES = 8192;
export const MAX_CLOCK_SKEW_MS = 60_000;
export const STEPS = Object.freeze(['received','acknowledged','dispatching','assigned','driver_safe','resolved','closed']);
export const CATEGORIES = Object.freeze(['tire','engine','tow','out_of_gas','lockout','battery','accident','other']);
// HaulDirect is a commercial transport platform. These are the existing
// Veloz SOS vehicle classes explicitly classified as commercial. Do not infer
// the service tier from cargo (e.g. a passenger car on a hotshot trailer).
export const DRIVER_TIER = 'commercial';
export const VEHICLES = Object.freeze(['class3_5_dually_hotshot','box_truck','class7_8_semi']);
export const FIXTURE = 'test-roadside-nv';
const ID = /^test-[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const INCIDENT_ID = /^sim-[a-f0-9]{32}$/;
const HEX_64 = /^[a-f0-9]{64}$/;
const NONCE = /^[a-f0-9]{32}$/;
const signatures = Object.freeze({
  partner: 'x-hd-partner', timestamp: 'x-hd-timestamp', nonce: 'x-hd-nonce',
  signature: 'x-hd-signature', response: 'x-hd-response-signature',
});

export class BridgeError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.name = 'SosBridgeError';
    this.code = code;
    this.status = status;
  }
}
export function requireCondition(condition, code, status = 400) {
  if (!condition) throw new BridgeError(code, status);
}
export function requireTestId(value, kind = 'id') {
  requireCondition(typeof value === 'string' && ID.test(value), 'invalid_' + kind);
  return value;
}
export function requireIncidentId(value) {
  requireCondition(typeof value === 'string' && INCIDENT_ID.test(value), 'invalid_incident_id');
  return value;
}
export function exactKeys(value, keys) {
  requireCondition(value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)), 'invalid_schema');
}
export function normalizeIntake(input) {
  exactKeys(input, ['mode','requestId','category','vehicleClass','hasTrailer','locationFixture']);
  requireCondition(input.mode === MODE, 'simulation_only', 403);
  requireTestId(input.requestId, 'request_id');
  requireCondition(CATEGORIES.includes(input.category), 'invalid_category');
  requireCondition(VEHICLES.includes(input.vehicleClass), 'commercial_vehicle_required', 422);
  requireCondition(typeof input.hasTrailer === 'boolean', 'invalid_trailer');
  requireCondition(input.locationFixture === FIXTURE, 'fixture_only', 403);
  return { mode: MODE, requestId: input.requestId, category: input.category,
    vehicleClass: input.vehicleClass, hasTrailer: input.hasTrailer, locationFixture: FIXTURE };
}
export function normalizeSubmission(input) {
  exactKeys(input, ['mode','requestId','category','vehicleClass','hasTrailer','locationFixture','tenantId','driverId','driverTier']);
  const { tenantId, driverId, driverTier, ...intake } = input;
  requireCondition(driverTier === DRIVER_TIER, 'commercial_tier_required', 403);
  return { ...normalizeIntake(intake), tenantId: requireTestId(tenantId, 'tenant'),
    driverId: requireTestId(driverId, 'driver'), driverTier: DRIVER_TIER };
}
export function normalizeStatusRequest(input) {
  exactKeys(input, ['mode','incidentId','tenantId','driverId']);
  requireCondition(input.mode === MODE, 'simulation_only', 403);
  return { mode: MODE, incidentId: requireIncidentId(input.incidentId),
    tenantId: requireTestId(input.tenantId, 'tenant'), driverId: requireTestId(input.driverId, 'driver') };
}
export function assertSecret(key) {
  requireCondition(Buffer.isBuffer(key) && key.length >= 32, 'invalid_service_secret', 503);
  return Buffer.from(key);
}
const hash = body => createHash('sha256').update(body).digest('hex');
const hmac = (key, text) => createHmac('sha256', key).update(text).digest('hex');
const requestMessage = (path, partner, stamp, nonce, raw) =>
  ['SOS-BRIDGE-v1','request',MODE,'POST',path,partner,stamp,nonce,hash(raw)].join('\n');
const responseMessage = (path, partner, nonce, status, raw) =>
  ['SOS-BRIDGE-v1','response',MODE,'POST',path,partner,nonce,String(status),hash(raw)].join('\n');
function equalHex(expected, actual) {
  return typeof actual === 'string' && HEX_64.test(actual) &&
    timingSafeEqual(Buffer.from(expected,'hex'), Buffer.from(actual,'hex'));
}
export function encodeBody(value) {
  const raw = Buffer.from(JSON.stringify(value), 'utf8');
  requireCondition(raw.length <= MAX_BODY_BYTES, 'body_too_large', 413);
  return raw;
}
export function decodeBody(raw) {
  requireCondition(Buffer.isBuffer(raw) && raw.length <= MAX_BODY_BYTES, 'body_too_large', 413);
  try { return JSON.parse(raw.toString('utf8')); }
  catch { throw new BridgeError('invalid_json'); }
}
export function signRequest({ path, raw, key, now = Date.now(), nonce = randomBytes(16).toString('hex') }) {
  requireCondition(Object.values(PATHS).includes(path), 'unknown_path');
  requireCondition(Number.isSafeInteger(now) && NONCE.test(nonce), 'invalid_signature_context');
  const stamp = String(now);
  const digest = hmac(key, requestMessage(path, PARTNER, stamp, nonce, raw));
  return { nonce, headers: new Headers({ 'content-type': 'application/json', [signatures.partner]: PARTNER,
    [signatures.timestamp]: stamp, [signatures.nonce]: nonce, [signatures.signature]: digest }) };
}
export function verifyRequest({ path, raw, headers, key, now = Date.now() }) {
  const partner = headers.get(signatures.partner), stamp = headers.get(signatures.timestamp),
    nonce = headers.get(signatures.nonce), digest = headers.get(signatures.signature);
  requireCondition(partner === PARTNER && typeof stamp === 'string' && /^\d{13}$/.test(stamp) &&
    typeof nonce === 'string' && NONCE.test(nonce) && Math.abs(now - Number(stamp)) <= MAX_CLOCK_SKEW_MS,
    'invalid_service_auth', 401);
  requireCondition(equalHex(hmac(key, requestMessage(path, partner, stamp, nonce, raw)), digest),
    'invalid_service_auth', 401);
  return { partner, nonce, stamp: Number(stamp) };
}
export function signedResponse({ path, auth, key, status, value }) {
  const raw = encodeBody(value);
  const digest = hmac(key, responseMessage(path, auth.partner, auth.nonce, status, raw));
  return new Response(raw, { status, headers: { 'content-type':'application/json',
    'cache-control':'no-store', [signatures.response]: digest } });
}
export function verifyResponse({ path, nonce, key, status, raw, headers }) {
  requireCondition(equalHex(hmac(key, responseMessage(path, PARTNER, nonce, status, raw)),
    headers.get(signatures.response)), 'unverified_response', 502);
  return decodeBody(raw);
}
export function validateReceipt(receipt, expectedIncidentId) {
  exactKeys(receipt, ['mode','incidentId','state','version','history','driverTier']);
  requireCondition(receipt.mode === MODE && receipt.driverTier === DRIVER_TIER, 'invalid_receipt', 502);
  requireIncidentId(receipt.incidentId);
  if (expectedIncidentId) requireCondition(receipt.incidentId === expectedIncidentId, 'wrong_incident', 502);
  requireCondition(Number.isInteger(receipt.version) && receipt.version >= 1 &&
    receipt.version <= STEPS.length && Array.isArray(receipt.history) &&
    receipt.history.length === receipt.version && receipt.state === STEPS[receipt.version - 1],
    'invalid_receipt', 502);
  let previous = 0;
  receipt.history.forEach((entry,i) => {
    exactKeys(entry, ['step','at']);
    requireCondition(entry.step === STEPS[i] && Number.isSafeInteger(entry.at) && entry.at >= previous,
      'invalid_receipt_history', 502);
    previous = entry.at;
  });
  return receipt;
}
