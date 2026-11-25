// Signed-out page check for the dispatch preview. No test records are written.
import { mkdirSync } from "node:fs";
import { chromium } from "/usr/local/lib/node_modules/playwright/index.mjs";

const base = (process.argv[2] ?? "https://2d60cadjfvlra7djizu4n-web-hauldirect.rork.live").replace(/\/$/, "");
const outDir = process.env.SHOT_DIR ?? "/tmp/hauldirect-dispatch-pages";
mkdirSync(outDir, { recursive: true });
const results = [];
const log = (ok, step, detail = "") => {
  results.push({ ok, step, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${step}${detail ? ` — ${detail}` : ""}`);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));

await page.goto(`${base}/`, { waitUntil: "networkidle" });
log(await page.getByRole("link", { name: "Operator Sign In" }).isVisible(), "Operator Sign In is on the request page");
log((await page.getByRole("link", { name: /Driver Sign In/i }).count()) === 0, "Driver Sign In is not on the public page");
log(await page.getByText("Open", { exact: true }).isVisible(), "calendar shows Open");
log(await page.getByText("Limited", { exact: true }).isVisible(), "calendar shows Limited");
log(await page.getByText("Booked", { exact: true }).isVisible(), "calendar shows Booked");
log(await page.getByText("nothing is held yet").isVisible(), "date is requested, not held");
await page.screenshot({ path: `${outDir}/request.png`, fullPage: true });

await page.goto(`${base}/operator/sign-in`, { waitUntil: "networkidle" });
log(await page.getByRole("heading", { name: "Operator Sign In" }).isVisible(), "operator sign-in form");
await page.goto(`${base}/driver/sign-in`, { waitUntil: "networkidle" });
log(await page.getByRole("heading", { name: "Driver Sign In" }).isVisible(), "driver sign-in form");
log((await page.locator('meta[name="robots"]').getAttribute("content"))?.includes("noindex") ?? false, "driver sign-in is noindex");
await page.screenshot({ path: `${outDir}/driver-sign-in.png` });

const missing = await page.goto(`${base}/track/notarealtoken123456`, { waitUntil: "networkidle" });
log(missing?.status() === 404, "unknown tracking page is 404", String(missing?.status()));
log(errors.length === 0, "no page errors", errors.join(" | "));

await browser.close();
const failed = results.filter((item) => !item.ok).length;
console.log(`DONE ${results.length - failed}/${results.length}`);
process.exit(failed ? 1 : 0);
