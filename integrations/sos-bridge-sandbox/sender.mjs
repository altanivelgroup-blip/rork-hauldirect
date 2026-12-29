// Sandbox server-to-server sender. No production host, Firebase client, or
// credentials. The auth callbacks must resolve identity from the server, not
// accept a client-supplied role/driver/company.
import { BridgeError, MODE, DRIVER_TIER, PATHS, assertSecret, encodeBody, normalizeIntake,
  normalizeSubmission, normalizeStatusRequest, requireCondition, requireTestId,
  signRequest, validateReceipt, verifyResponse, MAX_BODY_BYTES } from './protocol.mjs';

function sandboxOrigin(raw) {
  requireCondition(typeof raw === 'string', 'sandbox_origin_required', 503);
  // No external network, credentials, path, query, IPv6, or local DNS alias.
  requireCondition(/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(raw), 'sandbox_origin_required', 503);
  const url = new URL(raw);
  requireCondition(Number(url.port) > 0 && Number(url.port) <= 65535, 'sandbox_origin_required', 503);
  return url.origin;
}
export function createSandboxSender({ origin, secret, isEnabled = () => false,
  authorizeSession, canOperatorViewDriver = async () => false, request = fetch, now = Date.now }) {
  const target = sandboxOrigin(origin);
  const key = assertSecret(secret);
  requireCondition(typeof authorizeSession === 'function' && typeof canOperatorViewDriver === 'function',
    'authorization_not_configured', 503);

  const latestReceipts = new Map();
  function remember(receipt) {
    const old = latestReceipts.get(receipt.incidentId);
    if (old) {
      requireCondition(receipt.version >= old.version, 'stale_receipt', 502);
      for (let i=0;i<old.history.length;i++) requireCondition(
        receipt.history[i].step===old.history[i].step && receipt.history[i].at===old.history[i].at,
        'conflicting_receipt_history', 502);
    }
    // Copy the authenticated receipt so consumers cannot mutate cached history.
    latestReceipts.set(receipt.incidentId, structuredClone(receipt));
    return receipt;
  }
  async function actorFor(session) {
    requireCondition(isEnabled() === true, 'outbound_disabled', 503);
    const actor = await authorizeSession(session);
    requireCondition(actor?.active === true && ['driver','operator'].includes(actor.role), 'not_authorized', 403);
    requireTestId(actor.uid, 'actor');
    requireTestId(actor.tenantId, 'tenant');
    if (actor.role === 'driver') requireTestId(actor.driverId, 'driver');
    return actor;
  }
  async function send(path, body, expectedIncidentId) {
    requireCondition(isEnabled() === true, 'outbound_disabled', 503);
    const raw = encodeBody(body);
    const { nonce, headers } = signRequest({ path, raw, key, now: now() });
    let response, responseBody;
    try {
      response = await request(target + path, { method:'POST', headers, body:raw, redirect:'error',
        cache:'no-store', credentials:'omit', signal: AbortSignal.timeout(5000) });
      // Never trust a transport-level success alone.
      requireCondition(!response.redirected && (!response.url || response.url === target + path),
        'unexpected_response_origin', 502);
      // Bound the actual stream, not only Content-Length.
      const chunks = [];
      let bytes = 0;
      const reader = response.body?.getReader();
      requireCondition(reader, 'empty_response', 502);
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          requireCondition(bytes <= MAX_BODY_BYTES, 'response_too_large', 502);
          chunks.push(Buffer.from(value));
        }
      } finally { await reader.cancel().catch(() => {}); }
      responseBody = Buffer.concat(chunks);
    } catch (err) {
      if (err instanceof BridgeError) throw err;
      throw new BridgeError('delivery_unconfirmed', 503);
    }
    const value = verifyResponse({ path, nonce, key, status:response.status, raw:responseBody, headers:response.headers });
    if (!response.ok) {
      // Error responses are still signed. Never pass raw transport errors/PII through.
      throw new BridgeError(typeof value?.error === 'string' ? value.error : 'receiver_rejected', response.status);
    }
    return remember(validateReceipt(value, expectedIncidentId));
  }

  return Object.freeze({
    async submit(session, intake) {
      const actor = await actorFor(session);
      requireCondition(actor.role === 'driver', 'driver_required', 403);
      const data = normalizeSubmission({ ...normalizeIntake(intake), tenantId:actor.tenantId, driverId:actor.driverId, driverTier:DRIVER_TIER });
      return send(PATHS.submit, data);
    },
    async statusForDriver(session, incidentId) {
      const actor = await actorFor(session);
      requireCondition(actor.role === 'driver', 'driver_required', 403);
      const data = normalizeStatusRequest({ mode:MODE, incidentId, tenantId:actor.tenantId, driverId:actor.driverId });
      return send(PATHS.status, data, incidentId);
    },
    async statusForOperator(session, incidentId, driverId) {
      const actor = await actorFor(session);
      requireCondition(actor.role === 'operator', 'operator_required', 403);
      requireTestId(driverId, 'driver');
      // Resolve against server-owned fleet membership before sending a lookup.
      requireCondition(await canOperatorViewDriver(actor, driverId) === true, 'not_authorized', 403);
      const data = normalizeStatusRequest({ mode:MODE, incidentId, tenantId:actor.tenantId, driverId });
      return send(PATHS.status, data, incidentId);
    },
  });
}
