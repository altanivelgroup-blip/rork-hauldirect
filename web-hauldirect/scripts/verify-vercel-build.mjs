// Run only against the local, credential-free Vercel build. No remote requests.
import assert from "node:assert/strict";
import fs from "node:fs";
for (const key of ["FIREBASE_SERVICE_ACCOUNT", "FIREBASE_WEB_API_KEY", "HD_OPERATOR_EMAILS", "RESEND_API_KEY", "TWILIO_AUTH_TOKEN"]) {
  if (process.env[key]) throw new Error("Remove live environment credentials before testing the local demo.");
}
const { default: app } = await import("../.vercel/output/functions/__server.func/index.mjs");
const origin = "https://rork-hauldirect.vercel.app";
for (const [path, status] of [["/", 200], ["/api/health", 200], ["/api/config", 200], ["/dashboard", 200], ["/operator/sign-in", 200], ["/driver/sign-in", 200], ["/api/fleet", 401], ["/api/operator/me", 401], ["/api/operator/drivers", 401], ["/api/driver/me", 401], ["/api/fleet/card", 401], ["/api/fleet/appearance", 401]]) {
  const response = await app.fetch(new Request(origin + path), { waitUntil() {} });
  const body = await response.text();
  assert.equal(response.status, status, path);
  if (path === "/api/config") assert.deepEqual(JSON.parse(body), { mode: "demo", firebase: null });
  if (path === "/api/health") assert.deepEqual(JSON.parse(body), { ok: true });
  if (path === "/driver/sign-in") {
    assert.match(body, /My QR business card/);
    assert.match(body, /Locked business card/);
    assert.doesNotMatch(body, /Carrier business card QR code/);
  }
  if (!path.startsWith("/api")) assert.match(body, /HaulDirect/i);
  console.log("PASS", response.status, path);
}
for (const path of ["/favicon.png", "/images/hero-escalade-trailer.webp", "/images/escalade-featured.webp", "/icon.png"]) {
  assert.deepEqual(fs.readFileSync(".vercel/output/static" + path), fs.readFileSync("public" + path));
  console.log("PASS built asset", path);
}
