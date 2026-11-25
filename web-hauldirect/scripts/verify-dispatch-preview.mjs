// Live preview check for capacity, offers, tracking, and cleanup.
// Run: rork env run -- node web-hauldirect/scripts/verify-dispatch-preview.mjs
// Writes marked TEST records to the shared Firestore project, then deletes only those records.
import crypto from "node:crypto";

const base = (process.env.PREVIEW_URL ?? "https://2d60cadjfvlra7djizu4n-web-hauldirect.rork.live").replace(/\/$/, "");
const projectId = "hauldirect-16e5a";
const protectedRefs = ["HDR-B239HH", "HDR-LMABDM"];
const results = [];
const created = { jobs: [], drivers: [], refs: [] };
let operatorToken = "";
let savedCapacity = null;
let blockedDate = "";
let blockedWasSet = false;

function safe(value) {
  return String(value ?? "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/eyJ[A-Za-z0-9_-]{20,}/g, "[token]")
    .slice(0, 280);
}

function log(ok, step, detail = "") {
  results.push({ ok, step, detail: safe(detail) });
  console.log(`${ok ? "PASS" : "FAIL"} ${step}${detail ? ` — ${safe(detail)}` : ""}`);
}

function b64url(value) {
  return Buffer.from(value).toString("base64url");
}

function signJwt(account, payload) {
  const data = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify(payload))}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(data);
  return `${data}.${signer.sign(account.private_key).toString("base64url")}`;
}

async function googleAccess(account) {
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt(account, {
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/identitytoolkit",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  });
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const json = await response.json();
  if (!json.access_token) throw new Error(`token exchange ${response.status}`);
  return json.access_token;
}

async function operatorIdToken(account, apiKey, email) {
  const access = await googleAccess(account);
  const lookup = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:lookup`, {
    method: "POST",
    headers: { authorization: `Bearer ${access}`, "content-type": "application/json" },
    body: JSON.stringify({ email: [email] }),
  });
  const found = await lookup.json();
  let uid = found.users?.[0]?.localId;
  if (!uid) {
    const queried = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:query`, {
      method: "POST",
      headers: { authorization: `Bearer ${access}`, "content-type": "application/json" },
      body: JSON.stringify({ returnUserInfo: true, limit: 100 }),
    });
    const listed = await queried.json();
    const rows = listed.userInfo ?? listed.records ?? [];
    const allowed = (process.env.HD_OPERATOR_EMAILS ?? "")
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
    const match = rows.find((row) => allowed.includes(String(row.email ?? "").toLowerCase()));
    uid = match?.localId;
    if (!uid) {
      const keys = rows[0] ? Object.keys(rows[0]).join("+").slice(0, 80) : "none";
      throw new Error(`operator lookup ${lookup.status} users=${rows.length} allow=${allowed.length} keys=${keys}`);
    }
  }
  const now = Math.floor(Date.now() / 1000);
  const custom = signJwt(account, {
    iss: account.client_email,
    sub: account.client_email,
    aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
    iat: now,
    exp: now + 3600,
    uid,
  });
  const signed = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: custom, returnSecureToken: true }),
  });
  const json = await signed.json();
  if (!json.idToken) throw new Error(json.error?.message ?? `custom token ${signed.status}`);
  return json.idToken;
}

async function api(path, { method = "GET", token, body, form } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${base}${path}`, { method, headers, body: payload });
  const type = response.headers.get("content-type") ?? "";
  const json = type.includes("json") ? await response.json() : null;
  return { status: response.status, json, bytes: type.includes("pdf") ? response.headers.get("content-type") : "", text: json ? "" : (await response.text()).slice(0, 400) };
}

function iso(daysAhead) {
  return new Date(Date.now() + daysAhead * 864e5).toISOString().slice(0, 10);
}

function requestBody(date, name) {
  return {
    vehicleYear: "2022",
    vehicleMake: "Cadillac",
    vehicleModel: "Escalade",
    vin: "",
    pickupZip: "78701",
    deliveryZip: "75201",
    pickupDate: date,
    contactName: name,
    contactPhone: "5125550199",
    contactEmail: "test.dispatch.preview@example.com",
    testRun: "dispatch-preview",
    website: "",
  };
}

async function rememberJob(reference) {
  created.refs.push(reference);
  const listed = await api("/api/requests", { token: operatorToken });
  const row = listed.json?.requests?.find((item) => item.reference === reference);
  if (row?.id) created.jobs.push(row.id);
  return row;
}

async function cleanup() {
  if (operatorToken && savedCapacity !== null) {
    await api("/api/operator/schedule", { method: "POST", token: operatorToken, body: { action: "capacity", dailyCapacity: savedCapacity } }).catch(() => {});
  }
  if (operatorToken && blockedWasSet && blockedDate) {
    await api("/api/operator/schedule", {
      method: "POST",
      token: operatorToken,
      body: { action: "block", date: blockedDate, blocked: false, reason: "" },
    }).catch(() => {});
  }
  for (const id of created.jobs) {
    const removed = await api("/api/operator/jobs", { method: "POST", token: operatorToken, body: { action: "delete-test", id } }).catch((error) => ({
      status: 0,
      json: { error: error.message },
    }));
    log(removed.status === 200 && removed.json?.ok === true, `cleanup job ${id.slice(0, 6)}`, removed.json?.error ?? String(removed.status));
  }
  for (const id of created.drivers) {
    const removed = await api("/api/operator/jobs", { method: "POST", token: operatorToken, body: { action: "delete-test-driver", id } }).catch((error) => ({
      status: 0,
      json: { error: error.message },
    }));
    log(removed.status === 200 && removed.json?.ok === true, `cleanup driver ${id.slice(0, 6)}`, removed.json?.error ?? String(removed.status));
  }
}

const account = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT ?? "null");
const apiKey = process.env.FIREBASE_WEB_API_KEY ?? "";
const operatorEmail = (process.env.HD_OPERATOR_EMAILS ?? "").split(",")[0]?.trim() ?? "";
if (!account?.private_key || !apiKey || !operatorEmail) {
  console.log("FAIL missing operator credentials in the environment");
  process.exit(1);
}

try {
  operatorToken = await operatorIdToken(account, apiKey, operatorEmail);
  log(true, "operator custom-token sign-in");
} catch (error) {
  log(false, "operator custom-token sign-in", error.message);
  console.log(`DONE ${results.filter((item) => item.ok).length}/${results.length}`);
  process.exit(1);
}

try {
const beforeList = await api("/api/requests", { token: operatorToken });
const beforeRefs = new Set((beforeList.json?.requests ?? []).map((item) => item.reference));
log(beforeList.status === 200, "operator can list requests", String(beforeList.status));

const from = iso(21);
const to = iso(55);
const calendar = await api(`/api/availability?from=${from}&to=${to}`);
const days = calendar.json?.days ?? [];
const leaked = JSON.stringify(days).match(/contactName|reference|vin|phone|HDR-|street/i);
log(calendar.status === 200 && days.length > 0 && !leaked, "public calendar hides other customers", leaked?.[0] ?? `${days.length} days`);
const open = days.find((day) => day.state === "open");
const secondOpen = days.find((day) => day.state === "open" && day.date !== open?.date);
log(Boolean(open), "found an open day", open?.date ?? "none");
if (!open) {
  await cleanup();
  process.exit(1);
}

const schedule = await api(`/api/operator/schedule?from=${open.date}&to=${open.date}`, { token: operatorToken });
savedCapacity = schedule.json?.dailyCapacity ?? null;
log(typeof savedCapacity === "number", "read daily capacity", String(savedCapacity));

blockedDate = (secondOpen ?? open).date;
const block = await api("/api/operator/schedule", {
  method: "POST",
  token: operatorToken,
  body: { action: "block", date: blockedDate, blocked: true, reason: "TEST dispatch preview" },
});
blockedWasSet = block.status === 200 && block.json?.ok === true;
log(blockedWasSet, "block a day", block.json?.error ?? String(block.status));
const bookedPost = await api("/api/requests", { method: "POST", body: requestBody(blockedDate, "TEST Dispatch Preview") });
log(bookedPost.status === 422 && bookedPost.json?.fieldErrors?.pickupDate, "booked day is rejected and not stored", String(bookedPost.status));
const unblocked = await api("/api/operator/schedule", {
  method: "POST",
  token: operatorToken,
  body: { action: "block", date: blockedDate, blocked: false, reason: "" },
});
blockedWasSet = !(unblocked.status === 200);
log(unblocked.status === 200, "unblock the test day", String(unblocked.status));

const beforeState = (await api(`/api/availability?from=${open.date}&to=${open.date}`)).json?.days?.[0]?.state;
const pending = await api("/api/requests", { method: "POST", body: requestBody(open.date, "TEST Dispatch Preview") });
log(pending.status === 201 && pending.json?.mode === "live", "public request stored", pending.json?.reference ?? pending.json?.error ?? String(pending.status));
const pendingRow = pending.json?.reference ? await rememberJob(pending.json.reference) : null;
const afterPending = (await api(`/api/availability?from=${open.date}&to=${open.date}`)).json?.days?.[0]?.state;
log(afterPending === beforeState, "pending request does not reserve the day", `${beforeState} -> ${afterPending}`);

const confirmed = pendingRow
  ? await api("/api/request-status", { method: "POST", token: operatorToken, body: { id: pendingRow.id, status: "confirmed" } })
  : { status: 0, json: {} };
log(confirmed.status === 200 && confirmed.json?.status === "confirmed", "confirm consumes a slot", confirmed.json?.error ?? String(confirmed.status));
const afterConfirm = (await api(`/api/availability?from=${open.date}&to=${open.date}`)).json?.days?.[0]?.state;
log(afterConfirm === "limited" || afterConfirm === "booked", "confirmed pickup is visible as limited or booked", afterConfirm);

const stamp = Date.now().toString(36);
const password = `${crypto.randomBytes(18).toString("base64url")}aA1`;
const drivers = [];
for (const suffix of ["a", "b"]) {
  const createdDriver = await api("/api/operator/drivers", {
    method: "POST",
    token: operatorToken,
    body: {
      name: `TEST Dispatch ${suffix.toUpperCase()}`,
      email: `test.dispatch.${stamp}.${suffix}@example.com`,
      phone: "5125550100",
      carrier: "TEST",
      truck: "TEST truck",
      trailer: "TEST trailer",
      password,
    },
  });
  const id = createdDriver.json?.driver?.id;
  if (id) created.drivers.push(id);
  log(createdDriver.status === 200 && Boolean(id), `create test driver ${suffix}`, createdDriver.json?.error ?? createdDriver.json?.passwordNote ?? String(createdDriver.status));
  if (id) drivers.push({ id, email: `test.dispatch.${stamp}.${suffix}@example.com` });
}

async function driverToken(email) {
  const signed = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const json = await signed.json();
  if (!json.idToken) throw new Error(json.error?.message ?? "driver sign-in failed");
  return json.idToken;
}

if (drivers.length === 2 && pendingRow) {
  const offer = await api("/api/operator/jobs", {
    method: "POST",
    token: operatorToken,
    body: { action: "offer", id: pendingRow.id, driverId: drivers[0].id, payCents: 12500 },
  });
  log(offer.status === 200, "offer the load", offer.json?.error ?? String(offer.status));
  const tokenA = await driverToken(drivers[0].email).catch((error) => {
    log(false, "driver A sign-in", error.message);
    return "";
  });
  const tokenB = await driverToken(drivers[1].email).catch((error) => {
    log(false, "driver B sign-in", error.message);
    return "";
  });
  if (tokenA && tokenB) {
    const boardA = await api("/api/driver/board", { token: tokenA });
    const boardB = await api("/api/driver/board", { token: tokenB });
    const offerA = boardA.json?.offers?.find((item) => item.id === pendingRow.id);
    const offerKeys = Object.keys(offerA ?? {});
    log(Boolean(offerA) && !offerKeys.some((key) => /street|contact|phone|vin|email/i.test(key)), "offer hides street, name, and phone", offerKeys.join(","));
    log(!boardB.json?.offers?.some((item) => item.id === pendingRow.id), "second driver does not see the offer");
    const stranger = await api("/api/requests", { token: tokenA });
    log(stranger.status === 401 || stranger.status === 403, "driver cannot open the customer inbox", String(stranger.status));
    const race = await Promise.all([
      api("/api/driver/board", { method: "POST", token: tokenA, body: { action: "offer", id: pendingRow.id, decision: "accept" } }),
      api("/api/driver/board", { method: "POST", token: tokenA, body: { action: "offer", id: pendingRow.id, decision: "accept" } }),
    ]);
    log(race.filter((item) => item.status === 200).length === 1, "only one accept wins", race.map((item) => item.status).join(","));
    const stolen = await api("/api/driver/board", { method: "POST", token: tokenB, body: { action: "offer", id: pendingRow.id, decision: "accept" } });
    log(stolen.status === 409 || stolen.status === 403 || stolen.status === 422, "second driver cannot take the accepted load", String(stolen.status));
    const assigned = await api(`/api/driver/board?id=${pendingRow.id}`, { token: tokenA });
    log(Boolean(assigned.json?.job?.contactName) && Boolean(assigned.json?.job?.pickupZip), "street and contact appear after accept");

    const early = await api("/api/driver/board", {
      method: "POST",
      token: tokenA,
      body: { action: "status", id: pendingRow.id, status: "picked_up", locationLabel: "Austin, TX" },
    });
    log(early.status === 422, "pickup status needs a signed inspection", early.json?.error ?? String(early.status));

    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const form = new FormData();
    form.set("id", pendingRow.id);
    form.set("phase", "pickup");
    form.set("kind", "signature");
    form.set("file", new Blob([png], { type: "image/png" }), "signature.png");
    const uploaded = await api("/api/driver/inspection", { method: "POST", token: tokenA, form });
    log(uploaded.status === 200, "signature stored", uploaded.json?.error ?? String(uploaded.status));
    const saved = await api("/api/driver/inspection", {
      method: "POST",
      token: tokenA,
      body: { id: pendingRow.id, phase: "pickup", draft: { phase: "pickup", signerName: "TEST Signer", locationLabel: "Austin, TX", vin: "" } },
    });
    log(saved.status === 200, "inspection draft saved", saved.json?.error ?? String(saved.status));
    const signed = await api("/api/driver/inspection", {
      method: "POST",
      token: tokenA,
      body: { action: "sign", id: pendingRow.id, phase: "pickup", signerName: "TEST Signer" },
    });
    log(signed.status === 200, "inspection signed", signed.json?.error ?? String(signed.status));
    const picked = await api("/api/driver/board", {
      method: "POST",
      token: tokenA,
      body: { action: "status", id: pendingRow.id, status: "picked_up", locationLabel: "Austin, TX", latitude: "30.2672", longitude: "-97.7431" },
    });
    log(picked.status === 200, "marked picked up", picked.json?.error ?? String(picked.status));

    const tracking = await api("/api/operator/jobs", { method: "POST", token: operatorToken, body: { action: "tracking", id: pendingRow.id } });
    const trackingUrl = tracking.json?.trackingUrl ?? "";
    const token = trackingUrl.split("/track/")[1] ?? "";
    log(tracking.status === 200 && trackingUrl.startsWith(base), "tracking link uses the preview", tracking.json?.error ?? (token ? "issued" : "missing"));
    const live = token ? await api(`/api/track/${token}`) : { status: 0, json: {} };
    const viewKeys = Object.keys(live.json?.tracking ?? {});
    const privateKey = viewKeys.find((key) => /pay|phone|vin|street|email|contact/i.test(key));
    log(live.status === 200 && !privateKey && !JSON.stringify(live.json).includes("5125550199"), "public tracking hides pay, phone, and VIN", privateKey ?? String(live.status));
    const page = token ? await fetch(`${base}/track/${token}`) : null;
    const html = page ? await page.text() : "";
    log(page?.status === 200 && html.includes("Cadillac") && !html.includes("5125550199") && !html.includes("$125"), "tracking page shows the vehicle, not the phone or pay", String(page?.status ?? 0));
    const hiddenReport = await api(`/api/track/${token}?report=1`);
    log(hiddenReport.status === 404, "inspection PDF stays private until shared", String(hiddenReport.status));
    await api("/api/operator/jobs", { method: "POST", token: operatorToken, body: { action: "share", id: pendingRow.id, share: true } });
    const report = await api(`/api/track/${token}?report=1`);
    log(report.status === 200 && report.bytes === "application/pdf", "shared inspection PDF downloads", String(report.status));
    const revoked = await api("/api/operator/jobs", { method: "POST", token: operatorToken, body: { action: "tracking", id: pendingRow.id, revoke: true } });
    const dead = await api(`/api/track/${token}`);
    log(revoked.status === 200 && dead.status === 410, "revoked tracking link expires", String(dead.status));
    const missing = await fetch(`${base}/track/notarealtoken123456`);
    log(missing.status === 404, "unknown tracking link is a real 404", String(missing.status));
  }
}

const afterList = await api("/api/requests", { token: operatorToken });
const afterRefs = new Set((afterList.json?.requests ?? []).map((item) => item.reference));
for (const ref of protectedRefs) {
  if (beforeRefs.has(ref)) log(afterRefs.has(ref), `${ref} was not touched`);
}

} catch (error) {
  log(false, "unexpected", error instanceof Error ? error.message : "failed");
} finally {
  if (operatorToken) await cleanup();
}
const failed = results.filter((item) => !item.ok).length;
console.log(`DONE ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
