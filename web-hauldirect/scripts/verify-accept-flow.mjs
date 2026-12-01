// UI check of the driver Accept flow on the preview: decline stays, accept opens the job page,
// both stops and contact show, and the inspection steps are reachable. Marks and deletes its data.
// Run: rork env run -- node web-hauldirect/scripts/verify-accept-flow.mjs
import crypto from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium } from "/usr/local/lib/node_modules/playwright/index.mjs";

const base = (process.env.PREVIEW_URL ?? "https://2d60cadjfvlra7djizu4n-web-hauldirect.rork.live").replace(/\/$/, "");
const projectId = "hauldirect-16e5a";
const outDir = ".rork/tmp/accept-flow";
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
if (!account?.private_key || !apiKey || !operatorEmail) {
  console.log("FAIL missing credentials in the environment");
  process.exit(1);
}
const operatorToken = await operatorIdToken(account, apiKey, operatorEmail);

const stamp = Date.now().toString(36);
const driverEmail = `test.accept.${stamp}@example.com`;
const driverPassword = `${crypto.randomBytes(14).toString("base64url")}aA1`;
let jobId = "";
let driverId = "";

try {
  const pickupDate = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  const created = await api("/api/requests", {
    method: "POST",
    body: {
      vehicleYear: "2023", vehicleMake: "Cadillac", vehicleModel: "Escalade", vin: "",
      pickupZip: "78701", deliveryZip: "73301", pickupDate,
      contactName: `TEST Accept ${stamp}`, contactPhone: "5125550188",
      contactEmail: "test.accept@example.com", testRun: "dispatch-preview", website: "",
    },
  });
  log(created.status === 201, "test request created", created.json?.reference ?? created.status);
  const listed = await api("/api/requests", { token: operatorToken });
  jobId = listed.json?.requests?.find((item) => item.reference === created.json?.reference)?.id ?? "";
  log(Boolean(jobId), "test job id found", jobId);
  await api("/api/request-status", { method: "POST", token: operatorToken, body: { id: jobId, status: "confirmed" } });

  const driver = await api("/api/operator/drivers", {
    method: "POST",
    token: operatorToken,
    body: { name: `TEST Accept ${stamp}`, email: driverEmail, phone: "5125550177", carrier: "TEST", truck: "TEST", trailer: "TEST", password: driverPassword },
  });
  driverId = driver.json?.driver?.id ?? "";
  log(Boolean(driverId), "test driver created", driver.json?.error ?? driverId);
  await api("/api/operator/jobs", { method: "POST", token: operatorToken, body: { action: "offer", id: jobId, driverId, payCents: 9900 } });

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(`${base}/driver/sign-in`, { waitUntil: "networkidle" });
  await page.fill("#email", driverEmail);
  await page.fill("#password", driverPassword);
  await page.getByRole("button", { name: "Sign In" }).click();
  await page.waitForURL("**/driver", { timeout: 20000 });
  log(new URL(page.url()).pathname === "/driver", "driver signed in through the form", page.url());

  await page.goto(`${base}/driver/offers`, { waitUntil: "networkidle" });
  await page.getByText("Escalade").first().waitFor({ timeout: 15000 }).catch(() => {});
  const offerVisible = await page.getByText("Escalade").first().isVisible().catch(() => false);
  log(offerVisible, "offer visible on Offers");
  await page.screenshot({ path: `${outDir}/offers.png` });

  await page.getByRole("button", { name: "Decline" }).click();
  await page.waitForTimeout(1500);
  log(new URL(page.url()).pathname === "/driver/offers", "decline stays on Offers", page.url());
  log(await page.getByText("No offers right now.").isVisible().catch(() => false), "declined offer left the list");
  await page.screenshot({ path: `${outDir}/after-decline.png` });

  await api("/api/operator/jobs", { method: "POST", token: operatorToken, body: { action: "offer", id: jobId, driverId, payCents: 9900 } });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByText("Escalade").first().waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "Accept" }).click();
  await page.waitForURL(`**/driver/jobs/${jobId}`, { timeout: 20000 });
  log(new URL(page.url()).pathname === `/driver/jobs/${jobId}`, "accept opens the assigned job page", page.url());
  await page.getByText("Escalade").first().waitFor({ timeout: 15000 });
  log(await page.getByText("PICKUP", { exact: true }).isVisible(), "pickup stop shown");
  log(await page.getByText("DELIVERY", { exact: true }).isVisible(), "delivery stop shown");
  log(await page.getByText(`TEST Accept ${stamp}`).first().isVisible(), "contact name shown after accept");
  log(await page.getByRole("link", { name: /\(512\) 555-0188/ }).isVisible(), "contact phone shown after accept");
  log(await page.getByText("Address not provided").first().isVisible().catch(() => false), "unsaved street address labeled");
  await page.screenshot({ path: `${outDir}/job.png`, fullPage: true });

  await page.getByRole("button", { name: "Start pickup inspection" }).click();
  await page.waitForTimeout(4000);
  const arrivalShown = await page.getByText("Arrival", { exact: true }).isVisible().catch(() => false);
  if (!arrivalShown) {
    await page.screenshot({ path: `${outDir}/inspect-stuck.png`, fullPage: true });
    console.log(`inspect url=${page.url()} body=${(await page.locator("body").innerText().catch(() => "")).slice(0, 400).replace(/\s+/g, " ")}`);
  }
  log(arrivalShown, "pickup inspection opened at Arrival", page.url());
  await page.getByRole("button", { name: "Continue" }).click();
  log(await page.getByText("Odometer").isVisible(), "odometer step reachable");
  await page.getByRole("button", { name: "Continue" }).click();
  log(await page.getByText("OK", { exact: true }).first().isVisible().catch(() => false), "condition checklist reachable");
  await page.getByRole("button", { name: "Continue" }).click();
  log(await page.getByText("Tap the diagram to mark damage").isVisible(), "damage evidence step reachable");
  await page.screenshot({ path: `${outDir}/damage.png` });
  log(errors.length === 0, "no page errors", errors.join(" | "));
  await browser.close();
} catch (error) {
  log(false, "unexpected", error instanceof Error ? error.message : "failed");
} finally {
  if (jobId) {
    const job = await api("/api/operator/jobs", { method: "POST", token: operatorToken, body: { action: "delete-test", id: jobId } });
    log(job.status === 200, "cleanup test job", String(job.status));
  }
  if (driverId) {
    const driver = await api("/api/operator/jobs", { method: "POST", token: operatorToken, body: { action: "delete-test-driver", id: driverId } });
    log(driver.status === 200, "cleanup test driver", String(driver.status));
  }
}
const failed = results.filter((item) => !item.ok).length;
console.log(`DONE ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
