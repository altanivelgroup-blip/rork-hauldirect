// Browser check of the public request page and the operator sign-in path.
// Run: node web-hauldirect/scripts/verify-operator-flow.mjs <base url> [--submit]
// With OP_EMAIL and OP_PASSWORD in the environment it also signs in as that operator and opens the dashboard.
// --submit sends one clearly labelled TEST request ("TEST - safe to delete") as a signed-out customer.
import { chromium } from "/usr/local/lib/node_modules/playwright/index.mjs";

const base = (process.argv[2] ?? "https://hauldirect.rork.app").replace(/\/$/, "");
const doSubmit = process.argv.includes("--submit");
const outDir = process.env.SHOT_DIR ?? ".rork/web-verification/operator-flow";
const results = [];
const log = (ok, step, detail = "") => {
  results.push({ ok, step, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${step}${detail ? ` — ${detail}` : ""}`);
};

const browser = await chromium.launch();

async function newPage(viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const posts = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/requests")) posts.push(r.url());
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { context, page, posts, errors };
}

async function operatorLinkCheck(label, viewport, fill) {
  const { context, page, posts, errors } = await newPage(viewport);
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  if (fill) {
    await page.fill("#vehicleMake", "Cadillac");
    await page.fill("#pickupZip", "787");
  }
  const link = page.getByRole("link", { name: "Operator Sign In" });
  const visible = await link.isVisible();
  // Position from the top of the page, so a form that scrolled while filling still counts.
  const top = await link.evaluate((el) => el.getBoundingClientRect().top + window.scrollY).catch(() => null);
  log(visible && top !== null && top < 120, `${label}: Operator Sign In visible at top`, top !== null ? `top=${Math.round(top)}px` : "not found");
  await page.screenshot({ path: `${outDir}/${label}-form.png` });
  await link.click();
  await page.waitForURL("**/operator/sign-in", { timeout: 10000 }).catch(() => {});
  const url = new URL(page.url());
  log(url.pathname === "/operator/sign-in", `${label}: link opens /operator/sign-in`, url.pathname);
  const heading = await page
    .getByRole("heading", { name: "Operator Sign In" })
    .waitFor({ state: "visible", timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  log(heading, `${label}: sign-in form shown`);
  log(posts.length === 0, `${label}: no request was submitted`, `${posts.length} POSTs`);
  log(errors.length === 0, `${label}: no page errors`, errors.join(" | "));
  await page.screenshot({ path: `${outDir}/${label}-sign-in.png` });
  await context.close();
}

import { mkdirSync } from "node:fs";
mkdirSync(outDir, { recursive: true });

await operatorLinkCheck("mobile-blank", { width: 390, height: 844 }, false);
await operatorLinkCheck("mobile-partial", { width: 390, height: 844 }, true);
await operatorLinkCheck("desktop-blank", { width: 1280, height: 800 }, false);

// Signed out, the dashboard address sends people to sign-in rather than showing data.
{
  const { context, page } = await newPage({ width: 390, height: 844 });
  await page.goto(`${base}/operator`, { waitUntil: "networkidle" });
  await page.waitForURL("**/operator/sign-in", { timeout: 10000 }).catch(() => {});
  log(new URL(page.url()).pathname === "/operator/sign-in", "signed-out /operator redirects to sign-in", new URL(page.url()).pathname);
  await context.close();
}

if (doSubmit) {
  const { context, page, errors } = await newPage({ width: 390, height: 844 });
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  const pickup = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
  await page.selectOption("#vehicleYear", "2022");
  await page.fill("#vehicleMake", "Cadillac");
  await page.fill("#vehicleModel", "Escalade");
  await page.fill("#pickupZip", "78717");
  await page.fill("#deliveryZip", "60601");
  await page.fill("#pickupDate", pickup);
  await page.fill("#contactName", "TEST - safe to delete");
  await page.fill("#contactPhone", "5125550100");
  await page.fill("#contactEmail", "test@example.com");
  const responsePromise = page.waitForResponse((r) => r.url().includes("/api/requests") && r.request().method() === "POST");
  await page.locator('button[type="submit"]').click();
  const response = await responsePromise;
  const body = await response.json();
  log(response.ok() && body.ok && body.mode === "live", "signed-out customer submits a request", `${response.status()} ${JSON.stringify(body)}`);
  const shown = await page
    .getByText(body.reference ?? "@@none")
    .first()
    .waitFor({ state: "visible", timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  log(shown, "success screen shows the reference", body.reference);
  log(errors.length === 0, "submit: no page errors", errors.join(" | "));
  await page.screenshot({ path: `${outDir}/submit-success.png`, fullPage: false });
  console.log(`REFERENCE ${body.reference}`);
  await context.close();
}

if (process.env.OP_EMAIL && process.env.OP_PASSWORD) {
  for (const [label, viewport] of [
    ["mobile", { width: 390, height: 844 }],
    ["desktop", { width: 1280, height: 800 }],
  ]) {
    const { context, page, posts, errors } = await newPage(viewport);
    const meResponses = [];
    page.on("response", async (r) => {
      if (r.url().includes("/api/operator/me")) {
        const body = await r.json().catch(() => ({}));
        meResponses.push(`${r.status()} ${body.code ?? "ok"}${body.reason ? `:${body.reason}` : ""}`);
      }
      if (r.url().includes("identitytoolkit") && !r.ok()) meResponses.push(`identitytoolkit ${r.status()}`);
    });
    await page.goto(`${base}/`, { waitUntil: "networkidle" });
    await page.getByRole("link", { name: "Operator Sign In" }).click();
    await page.waitForURL("**/operator/sign-in");
    await page.fill("#email", process.env.OP_EMAIL);
    await page.fill("#password", process.env.OP_PASSWORD);
    await page.getByRole("button", { name: "Sign In" }).click();
    const reached = await page
      .waitForURL((u) => new URL(u).pathname === "/operator", { timeout: 20000 })
      .then(() => true)
      .catch(() => false);
    if (!reached) {
      const alert = await page.getByRole("alert").first().textContent({ timeout: 3000 }).catch(() => null);
      await page.screenshot({ path: `${outDir}/${label}-sign-in-failed.png` });
      log(
        false,
        `${label}: operator signs in and lands on the dashboard`,
        `${alert ?? new URL(page.url()).pathname} | access checks: ${meResponses.join(", ") || "none"} | errors: ${errors.join(" | ")}`,
      );
    } else {
      const dash = await page
        .getByRole("heading", { name: "Transport requests" })
        .waitFor({ state: "visible", timeout: 15000 })
        .then(() => true)
        .catch(() => false);
      log(dash, `${label}: operator signs in and lands on the dashboard`);
      await page.waitForSelector("text=LIVE · FIRESTORE", { timeout: 15000 }).catch(() => {});
      const live = await page.getByText("LIVE · FIRESTORE").isVisible().catch(() => false);
      log(live, `${label}: dashboard loaded requests from Firestore through the server`);
      log(posts.length === 0, `${label}: blank form was not submitted on the way`, `${posts.length} POSTs`);
      log(errors.length === 0, `${label}: no page errors`, errors.join(" | "));
      await page.screenshot({ path: `${outDir}/${label}-dashboard.png` });

      if (label === "mobile" && process.env.DECIDE_CONFIRM) {
        await page.getByRole("tab", { name: /All/ }).click();
        const confirmBtn = page.getByRole("button", { name: `Confirm ${process.env.DECIDE_CONFIRM}` });
        if (await confirmBtn.isVisible().catch(() => false)) {
          const res = page.waitForResponse((r) => r.url().includes("/api/request-status"));
          await confirmBtn.click();
          const r = await res;
          log(r.ok(), `confirm ${process.env.DECIDE_CONFIRM}`, `${r.status()} ${await r.text()}`);
        } else log(false, `confirm ${process.env.DECIDE_CONFIRM}`, "button not found");
      }
      if (label === "mobile" && process.env.DECIDE_DECLINE) {
        const declineBtn = page.getByRole("button", { name: `Decline ${process.env.DECIDE_DECLINE}` });
        if (await declineBtn.isVisible().catch(() => false)) {
          await declineBtn.click();
          const res = page.waitForResponse((r) => r.url().includes("/api/request-status"));
          await page.getByRole("button", { name: `Tap again to decline ${process.env.DECIDE_DECLINE}` }).click();
          const r = await res;
          log(r.ok(), `decline ${process.env.DECIDE_DECLINE} (two taps)`, `${r.status()} ${await r.text()}`);
        } else log(false, `decline ${process.env.DECIDE_DECLINE}`, "button not found");
        await page.waitForTimeout(800);
        await page.screenshot({ path: `${outDir}/mobile-decided.png` });
      }

      // Signing out returns to the sign-in page.
      await page.getByRole("button", { name: "Sign out" }).click();
      const out = await page
        .waitForURL("**/operator/sign-in", { timeout: 10000 })
        .then(() => true)
        .catch(() => false);
      log(out, `${label}: sign out returns to sign-in`);
    }
    await context.close();
  }
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
