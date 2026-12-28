// Dashboard check on the preview (API + browser). Marks and deletes its data.
// Run: rork env run -- node web-hauldirect/scripts/verify-fleet.mjs
import crypto from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium } from "/usr/local/lib/node_modules/playwright/index.mjs";

const base = (process.env.PREVIEW_URL ?? "https://2d60cadjfvlra7djizu4n-web-hauldirect.rork.live").replace(/\/$/, "");
const projectId = "hauldirect-16e5a";
const outDir = ".rork/tmp/fleet";
mkdirSync(outDir, { recursive: true });
const results = [];
const log = (ok, step, detail = "") => {
  results.push({ ok, step, detail: String(detail).slice(0, 200) });
  console.log(`${ok ? "PASS" : "FAIL"} ${step}${detail ? ` — ${String(detail).slice(0, 200)}` : ""}`);
};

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
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: signJwt(account, {
        iss: account.client_email,
        scope: "https://www.googleapis.com/auth/identitytoolkit",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      }),
    }),
  }).then((r) => r.json());
  if (!res.access_token) throw new Error(res.error_description ?? "google token failed");
  return res.access_token;
}
async function operatorIdToken(account, apiKey, email) {
  const now = Math.floor(Date.now() / 1000);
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
    const allowed = (process.env.HD_OPERATOR_EMAILS ?? "").split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
    uid = rows.find((row) => allowed.includes(String(row.email ?? "").toLowerCase()))?.localId;
    if (!uid) throw new Error(`operator lookup ${lookup.status} users=${rows.length} allow=${allowed.length}`);
  }
  const signed = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: signJwt(account, {
      iss: account.client_email,
      sub: account.client_email,
      aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
      iat: now,
      exp: now + 3600,
      uid,
    }), returnSecureToken: true }),
  }).then((r) => r.json());
  if (!signed.idToken) throw new Error(signed.error?.message ?? "custom token failed");
  return signed.idToken;
}

async function api(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body) headers["content-type"] = "application/json";
  const res = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}

const account = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT ?? "null");
const apiKey = process.env.FIREBASE_WEB_API_KEY ?? "";
const operatorEmail = (process.env.HD_OPERATOR_EMAILS ?? "").split(",")[0]?.trim() ?? "";
const operatorToken = await operatorIdToken(account, apiKey, operatorEmail);
const stamp = Date.now().toString(36);
const driverEmail = `test.fleet.${stamp}@example.com`;
const driverPassword = ["Aa1", crypto.randomUUID()].join("!");
const testRun = "dispatch-preview";
let driverId = "";
let browser;
const before = (await api("/api/fleet", { token: operatorToken })).json;
log(Array.isArray(before?.loads), "owner snapshot", before?.error ?? `units=${before?.units?.length} loads=${before?.loads?.length}`);
const oldIds = new Set([...(before?.units ?? []), ...(before?.loads ?? [])].map((x) => x.id));
const post = (body, token = operatorToken) => api("/api/fleet", { method: "POST", token, body: { testRun, ...body } });
async function file(token, fields, bytes, type) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  form.set("file", new File([bytes], "f", { type }));
  const res = await fetch(`${base}/api/fleet/file`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
  return { status: res.status, json: await res.json().catch(() => null) };
}
try {
  log((await api("/api/fleet")).status === 401, "signed-out request refused");
  const made = await api("/api/operator/drivers", { method: "POST", token: operatorToken, body: { name: `TEST Fleet ${stamp}`, email: driverEmail, phone: "5125550177", carrier: "TEST", truck: "TEST", trailer: "TEST", password: driverPassword } });
  driverId = made.json?.driver?.id ?? "";
  log(Boolean(driverId), "test driver created", made.json?.error ?? "");

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/dashboard`, { waitUntil: "networkidle" });
  log(await page.getByRole("link", { name: "Operator sign in" }).isVisible(), "signed-out dashboard offers sign-in");
  await page.goto(`${base}/driver/sign-in`, { waitUntil: "networkidle" });
  await page.fill("#email", driverEmail);
  await page.fill("#password", driverPassword);
  await page.getByRole("button", { name: "Sign In" }).click();
  await page.waitForURL("**/driver", { timeout: 20000 });
  // The owner password isn't available to tests: send the owner's token from the browser instead, and mark new records as tests.
  let asOwner = true;
  await page.route("**/api/fleet**", async (route) => {
    const request = route.request();
    if (!asOwner) return route.continue();
    const headers = { ...request.headers(), authorization: `Bearer ${operatorToken}` };
    if (request.method() === "POST" && headers["content-type"]?.startsWith("application/json")) {
      return route.continue({ headers, postData: JSON.stringify({ ...request.postDataJSON(), testRun }) });
    }
    return route.continue({ headers });
  });
  await page.getByRole("link", { name: "Dispatch Dashboard →" }).click();
  await page.getByText("Avg Rate / Mile").waitFor({ timeout: 20000 });

  const emptyFleet = before.units.length === 0;
  if (emptyFleet) {
    await page.getByRole("button", { name: "Add Truck" }).click();
    await page.fill("#unitNumber", "TEST-1");
    await page.fill("#specs", "TEST Ram 5500");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("heading", { name: "My Rig & Loads" }).waitFor({ timeout: 20000 });
    log(true, "one truck shows My Rig & Loads");
    await page.getByRole("button", { name: "Create / Self-Dispatch Load" }).click();
    log((await page.locator("#truckId").count()) === 0, "single mode hides truck/driver fields");
    for (const [id, value] of Object.entries({ originCity: "TEST Austin", originState: "tx", destCity: "TEST Dallas", destState: "tx", vin: "1GYS4HKL8MR123456", make: "Cadillac", rate: "1000", loadedMiles: "200", deadheadMiles: "50" })) await page.fill(`#${id}`, value);
    log(await page.getByText("$4.00").isVisible(), "live rate per mile");
    await page.getByRole("button", { name: "Dispatch load" }).click();
    await page.getByRole("cell", { name: /TEST Austin, TX/ }).waitFor({ timeout: 20000 });
    log(true, "load created from the form");
    for (const label of ["Start to pickup", "Picked up"]) {
      await page.getByRole("button", { name: label }).click();
      await page.getByRole("button", { name: label }).waitFor({ state: "detached", timeout: 20000 });
    }
    log(await page.getByRole("button", { name: "Mark delivered" }).isVisible(), "status moved to In Transit");
    await page.getByRole("button", { name: "BOL & Inspection Photos" }).click();
    const pickup = page.getByRole("dialog").locator("section").first();
    const png = await page.screenshot({ type: "jpeg", clip: { x: 0, y: 0, width: 300, height: 300 } });
    await pickup.locator('input[type="file"]').setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: png });
    await pickup.locator("img").first().waitFor({ timeout: 20000 });
    log(true, "pickup photo uploaded and displayed");
    await pickup.getByPlaceholder("Signer's name").fill("TEST Signer");
    const box = await pickup.locator("canvas").boundingBox();
    await pickup.locator("canvas").scrollIntoViewIfNeeded();
    const b = (await pickup.locator("canvas").boundingBox()) ?? box;
    await page.mouse.move(b.x + 20, b.y + 40);
    await page.mouse.down();
    await page.mouse.move(b.x + 160, b.y + 70, { steps: 8 });
    await page.mouse.up();
    await pickup.getByRole("button", { name: "Sign off" }).click();
    await pickup.getByText("Signed by TEST Signer").waitFor({ timeout: 20000 });
    log(true, "pickup sign-off saved");
    await page.screenshot({ path: `${outDir}/signoff.png` });
    await page.keyboard.press("Escape");
    await page.screenshot({ path: `${outDir}/single.png`, fullPage: true });
  }
  await post({ action: "addUnit", kind: "truck", unitNumber: `TEST-2-${stamp}`, driverId });
  await post({ action: "addUnit", kind: "trailer", unitNumber: `TEST-T-${stamp}` });
  let snap = (await api("/api/fleet", { token: operatorToken })).json;
  const truck2 = snap.units.find((u) => u.unitNumber === `TEST-2-${stamp}`);
  const trailer = snap.units.find((u) => u.unitNumber === `TEST-T-${stamp}`);
  log(Boolean(truck2 && trailer), "second truck and trailer added");
  const load = { action: "createLoad", originCity: "TEST Waco", originState: "TX", destCity: "TEST Tulsa", destState: "OK", pickupDate: "2027-01-05", deliveryDate: "2027-01-06", equipment: "gooseneck40", rateCents: 90000, loadedMiles: 300, deadheadMiles: 0 };
  log((await post(load)).status === 422, "load without truck refused");
  const created = await post({ ...load, truckId: truck2.id, driverId });
  log(created.status === 200, "load assigned to driver", created.json?.error ?? "");
  const mine = created.json.loads.find((l) => l.originCity === "TEST Waco" && !oldIds.has(l.id));
  log(created.json.kpis.activeLoads >= 1 && created.json.kpis.avgRatePerMileCents > 0, "KPIs computed", JSON.stringify(created.json.kpis));
  const driverToken = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: driverEmail, password: driverPassword, returnSecureToken: true }) }).then((r) => r.json()).then((r) => r.idToken);
  const view = (await api("/api/fleet", { token: driverToken })).json;
  log(view.me.role === "driver" && view.loads.length === 1 && view.loads[0].id === mine.id && view.kpis === null, "driver sees only the assigned load");
  log((await post({ ...load, truckId: truck2.id, driverId }, driverToken)).status === 403, "driver cannot create loads");
  log((await post({ action: "advance", id: mine.id, from: "booked" }, driverToken)).status === 200, "driver advances own load");
  log((await post({ action: "advance", id: mine.id, from: "booked" }, driverToken)).status === 409, "double tap does not skip a status");
  const other = snap.loads.find((l) => l.originCity === "TEST Austin");
  if (other) {
    log((await post({ action: "advance", id: other.id, from: other.status }, driverToken)).status === 404, "driver cannot touch another load");
    const key = other.pickup.photos[0]?.key;
    const denied = await fetch(`${base}/api/fleet/file?id=${other.id}&key=${encodeURIComponent(key)}`, { headers: { authorization: `Bearer ${driverToken}` } });
    log(denied.status === 404, "driver cannot read another load's photo");
    log((await file(operatorToken, { id: other.id, phase: "pickup", kind: "photo" }, "x", "image/jpeg")).status === 409, "signed pickup is locked");
  }
  log((await file(driverToken, { id: mine.id, phase: "delivery", kind: "photo" }, "x", "image/jpeg")).status === 422, "delivery sign-off waits for transit");
  const shop = await post({ action: "unitStatus", id: truck2.id, status: "maintenance" });
  log(shop.json?.units.find((u) => u.id === truck2.id)?.status === "maintenance", "truck sent to shop");
  await post({ action: "unitStatus", id: truck2.id, status: "available" });

  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Fleet Dispatch" }).waitFor({ timeout: 20000 });
  log(await page.getByLabel("Truck", { exact: true }).isVisible(), "two trucks show Fleet Dispatch with filters");
  await page.getByLabel("Truck", { exact: true }).selectOption(truck2.id);
  log((await page.getByRole("cell", { name: /TEST Austin/ }).count()) === 0 && (await page.getByRole("cell", { name: /TEST Waco/ }).count()) === 1, "truck filter narrows the board");
  await page.screenshot({ path: `${outDir}/fleet.png`, fullPage: true });
  await page.getByRole("button", { name: "es", exact: true }).click();
  log(await page.getByRole("heading", { name: "Despacho de flota" }).isVisible(), "Spanish labels");
  await page.getByRole("button", { name: "en", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  log(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways page scroll on phone");
  await page.screenshot({ path: `${outDir}/phone.png` });
  asOwner = false;
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "My Assigned Loads" }).waitFor({ timeout: 20000 });
  log((await page.getByRole("button", { name: "Create / Self-Dispatch Load" }).count()) === 0, "driver UI has no create button");
  log(errors.length === 0, "no page errors", errors.join(" | "));
} catch (error) {
  log(false, "unexpected", error instanceof Error ? error.message : "failed");
} finally {
  await browser?.close();
  const after = (await api("/api/fleet", { token: operatorToken })).json;
  for (const item of [...(after?.loads ?? []), ...(after?.units ?? [])]) {
    if (!oldIds.has(item.id)) await post({ action: "deleteTest", id: item.id });
  }
  const left = (await api("/api/fleet", { token: operatorToken })).json;
  log(left.loads.length === before.loads.length && left.units.length === before.units.length, "cleanup test fleet records");
  if (driverId) {
    const gone = await api("/api/operator/jobs", { method: "POST", token: operatorToken, body: { action: "delete-test-driver", id: driverId } });
    log(gone.status === 200, "cleanup test driver");
  }
}
const failed = results.filter((item) => !item.ok).length;
console.log(`DONE ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
