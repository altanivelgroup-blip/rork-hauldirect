// Invoicing, QR card and direct-lead check on the preview. Marks and deletes its data.
// Run: rork env run -- node web-hauldirect/scripts/verify-phase4.mjs
import crypto from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium } from "/usr/local/lib/node_modules/playwright/index.mjs";

const base = (process.env.PREVIEW_URL ?? "https://2d60cadjfvlra7djizu4n-web-hauldirect.rork.live").replace(/\/$/, "");
const projectId = "hauldirect-16e5a";
const outDir = ".rork/tmp/phase4";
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
const testRun = "dispatch-preview";
const stamp = Date.now().toString(36);
const post = (body) => api("/api/fleet", { method: "POST", token: operatorToken, body: { testRun, ...body } });
const snapshot = async () => (await api("/api/fleet", { token: operatorToken })).json;
const ids = (s) => [...s.loads, ...s.units, ...s.invoices, ...s.leads].map((x) => x.id);
const before = await snapshot();
const oldIds = new Set(ids(before));
const hadProfile = Boolean(before.profile);
let browser;
const seen = [];
let driverId = "";
try {
  log(Array.isArray(before.invoices), "snapshot has invoices and leads", `profile=${hadProfile} sending=${JSON.stringify(before.sending)}`);
  if (!hadProfile) {
    const saved = await post({ action: "saveProfile", companyName: `TEST Carrier ${stamp}`, driverName: "TEST Driver", phone: "5125550100", email: "test@example.com", usdot: "1234567", mc: "765432", insurance: "TEST $1M cargo", equipment: "TEST 40ft gooseneck", paymentLink: "https://example.com/pay" });
    log(saved.status === 200 && Boolean(saved.json?.profile?.slug), "card saved", saved.json?.error ?? saved.json?.profile?.url);
  }
  const slug = (await snapshot()).profile.slug;
  await post({ action: "addUnit", kind: "truck", unitNumber: `TEST-4-${stamp}` });
  const truck = (await snapshot()).units.find((u) => u.unitNumber === `TEST-4-${stamp}`);
  const load = { action: "createLoad", truckId: truck.id, driverId: "owner", originCity: "TEST Waco", originState: "TX", destCity: "TEST Tulsa", destState: "OK", pickupDate: "2027-01-05", deliveryDate: "2027-01-06", equipment: "gooseneck40", rateCents: 90000, loadedMiles: 300, deadheadMiles: 0, make: "Cadillac", contactName: "TEST Shipper", contactEmail: "test.shipper@example.com", contactPhone: "5125550111", contactLang: "es" };
  log((await post({ ...load, autoSend: true })).status === 422, "auto-send refused while not connected");
  const made = await post(load);
  const mine = made.json?.loads?.find((l) => l.originCity === "TEST Waco" && !oldIds.has(l.id));
  log(mine?.contact?.lang === "es", "load created with contact", made.json?.error ?? "");
  log((await post({ action: "createInvoice", id: mine.id })).status === 422, "no invoice before delivery");
  let current = mine;
  for (let i = 0; i < 4 && current.status !== "delivered"; i++) current = (await post({ action: "advance", id: mine.id, from: current.status })).json.loads.find((l) => l.id === mine.id);
  let snap = await snapshot();
  const invoice = snap.invoices.find((i) => i.loadId === mine.id);
  log(Boolean(invoice) && invoice.amountCents === 90000 && invoice.status === "unpaid", "invoice created at delivery", invoice?.number);
  log((await post({ action: "sendInvoice", id: invoice.id, channel: "email", opened: false })).status === 409, "server send refused while not connected");
  await post({ action: "sendInvoice", id: invoice.id, channel: "email", opened: true });
  await post({ action: "sendInvoice", id: invoice.id, channel: "sms", opened: true, reminder: true });

  browser = await chromium.launch();
  const errors = [];
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  phone.on("pageerror", (e) => errors.push(e.message));
  const seenRequests = [];
  phone.on("request", (r) => seenRequests.push(`${r.method()} ${r.url().slice(0, 110)}`));
  globalThis.seenRequests = seenRequests;
  await phone.goto(`${base}/invoice/${invoice.id}`);
  await phone.getByRole("button", { name: /Descargar PDF/ }).waitFor({ timeout: 20000 });
  log(true, "public invoice opens in Spanish without sign-in");
  const download = phone.waitForEvent("download", { timeout: 20000 });
  await phone.getByRole("button", { name: /Descargar PDF/ }).click();
  log((await download).suggestedFilename() === `${invoice.number}.pdf`, "PDF downloads");
  await phone.screenshot({ path: `${outDir}/invoice.png`, fullPage: true });
  await phone.waitForTimeout(2500);
  snap = await snapshot();
  const types = snap.invoices.find((i) => i.id === invoice.id).events.map((e) => e.type);
  log(["created", "opened_email", "reminderOpened_sms", "viewed"].every((t) => types.includes(t)), "timeline", types.join(","));
  const paid = (await post({ action: "markPaid", id: invoice.id })).json.invoices.find((i) => i.id === invoice.id);
  log(paid.status === "paid", "marked paid");
  log((await api("/api/public/invoice/nope")).status === 404, "unknown invoice 404");
  log((await api(`/api/public/invoice/${invoice.id}?key=fleet/other.jpg`)).status === 404, "foreign photo key refused");

  await phone.goto(`${base}/c/${slug}`);
  await phone.getByRole("button", { name: "Send request" }).waitFor({ timeout: 20000 });
  await phone.screenshot({ path: `${outDir}/card.png`, fullPage: true });
  const vcf = await fetch(`${base}/api/public/card/${slug}?vcf=1`);
  log(vcf.ok && (await vcf.text()).startsWith("BEGIN:VCARD"), "vCard downloads");
  await phone.getByRole("button", { name: "Send request" }).click();
  await phone.getByRole("alert").waitFor({ timeout: 20000 });
  log(true, "empty request refused");
  for (const [id, value] of Object.entries({ pickup: "TEST Austin", delivery: "TEST Reno", cargo: "TEST two sedans", contactName: "TEST Lead", phone: "5125550122" })) await phone.fill(`#${id}`, value);
  // Mark the public request as a test so it is removable and doesn't email the owner.
  await phone.route("**/api/public/card/**", (route) => route.request().method() === "POST" ? route.continue({ postData: JSON.stringify({ ...route.request().postDataJSON(), testRun }) }) : route.continue());
  await phone.getByRole("button", { name: "Send request" }).click();
  await phone.getByText("Request sent.").waitFor({ timeout: 20000 });
  snap = await snapshot();
  const lead = snap.leads.find((l) => l.contactName === "TEST Lead");
  log(Boolean(lead), "direct lead reaches the dashboard");
  seen.push(lead.id);
  const booked = await post({ ...load, originCity: "TEST Austin", leadId: lead.id });
  log(booked.status === 200 && !booked.json.leads.some((l) => l.id === lead.id), "booking clears the lead", booked.json?.error ?? "");
  const driverEmail = `test.phase4.${stamp}@example.com`;
  const driverPassword = ["Aa1", crypto.randomUUID()].join("!");
  const made2 = await api("/api/operator/drivers", { method: "POST", token: operatorToken, body: { name: `TEST Phase4 ${stamp}`, email: driverEmail, phone: "5125550177", carrier: "TEST", truck: "TEST", trailer: "TEST", password: driverPassword } });
  driverId = made2.json?.driver?.id ?? "";
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/driver/sign-in`);
  await page.waitForTimeout(3000);
  await page.fill("#email", driverEmail);
  await page.fill("#password", driverPassword);
  await page.getByRole("button", { name: "Sign In" }).click();
  await page.waitForURL("**/driver", { timeout: 20000 });
  await page.route("**/api/fleet**", async (route) => {
    const request = route.request();
    const headers = { ...request.headers(), authorization: `Bearer ${operatorToken}` };
    if (request.method() === "POST") return route.continue({ headers, postData: JSON.stringify({ ...request.postDataJSON(), testRun }) });
    return route.continue({ headers });
  });
  await page.getByRole("link", { name: "Dispatch Dashboard →" }).click();
  await page.getByText("Avg Rate / Mile").waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: "My QR Card" }).click();
  await page.getByRole("button", { name: "Save QR to Photos" }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${outDir}/card-drawer.png` });
  const qr = page.waitForEvent("download", { timeout: 15000 });
  await page.getByRole("button", { name: "Save QR to Photos" }).click();
  log((await qr).suggestedFilename().endsWith("-qr.png"), "card drawer opens and QR downloads");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Invoice", exact: true }).last().click();
  await page.getByRole("button", { name: "Send via Email" }).first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${outDir}/invoice-drawer.png` });
  log(true, "invoice drawer opens");
  log(errors.length === 0, "no page errors", errors.join(" | "));
} catch (error) {
  log(false, "unexpected", error instanceof Error ? error.message : "failed");
  console.log((globalThis.seenRequests ?? []).slice(-12).join("\n"));
} finally {
  await browser?.close();
  const after = await snapshot();
  // Booked or dismissed leads leave the snapshot, so delete them while listing ids collected above.
  for (const id of new Set([...ids(after), ...seen])) if (!oldIds.has(id)) await post({ action: "deleteTest", id });
  if (!hadProfile) await post({ action: "deleteTest", id: "main" });
  const left = await snapshot();
  log(left.loads.length === before.loads.length && left.units.length === before.units.length && left.invoices.length === before.invoices.length && left.leads.length === before.leads.length && Boolean(left.profile) === hadProfile, "cleanup test records");
}
if (driverId) log((await api("/api/operator/jobs", { method: "POST", token: operatorToken, body: { action: "delete-test-driver", id: driverId } })).status === 200, "cleanup test driver");
const failed = results.filter((item) => !item.ok).length;
console.log(`DONE ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
