// Credential-free browser regression. Run against a local, disconnected VERCEL_ENV=preview server.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const base = process.env.HD_LOCAL_PREVIEW || "http://127.0.0.1:4185";
assert.match(base, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,headless:true,args:["--no-sandbox"]});
const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
page.setDefaultTimeout(20000);
const unexpected = [];
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
await page.route("**/*",route=> {
  const url=new URL(route.request().url());
  if(url.origin!==base && !["blob:","data:"].includes(url.protocol)) {unexpected.push(url.origin);return route.abort();}
  if(url.pathname.startsWith("/api/fleet") || url.pathname.startsWith("/api/operator")) {unexpected.push(url.pathname);return route.abort();}
  return route.continue();
});
const button = (name,scope=page)=>scope.getByRole("button",{name,exact:true});
const visible=async locator=>{await locator.waitFor({state:"visible"});};
const screenshot=async name=>{if(process.env.HD_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.HD_SCREENSHOT_DIR}/${name}.png`,fullPage:true});};
const mark=step=>console.log(`PASS ${step}`);
async function closeDrawer(){await page.getByRole("dialog").getByRole("button",{name:"Close",exact:true}).click();}
async function signPhase(phase){
  const dialog=page.getByRole("dialog");
  await visible(dialog.getByText("TEST EVIDENCE ONLY",{exact:false}));
  assert.equal(await dialog.locator("canvas").count(),0);
  const data=await page.evaluate(()=>{const c=document.createElement("canvas");c.width=160;c.height=100;const ctx=c.getContext("2d");ctx.fillStyle="#7c93a2";ctx.fillRect(0,0,160,100);ctx.fillStyle="#182a35";ctx.fillRect(20,30,120,45);return c.toDataURL("image/jpeg").split(",")[1];});
  await dialog.getByLabel("Add photos from device").setInputFiles({name:"fictional-test-photo.jpg",mimeType:"image/jpeg",buffer:Buffer.from(data,"base64")});
  await visible(dialog.getByText("Photo evidence saved.",{exact:true}));
  await dialog.locator(`#${phase}-signer`).fill(phase==="pickup"?"Test Shipper":"Test Receiver");
  await button("Save signature",dialog).click();
  await visible(dialog.getByRole("alert")); // empty signature rejected
  const pad=dialog.locator("canvas"); await pad.scrollIntoViewIfNeeded();
  const box=await pad.boundingBox();assert.ok(box);
  await page.mouse.move(box.x+30,box.y+40);await page.mouse.down();await page.mouse.move(box.x+75,box.y+90,{steps:10});await page.mouse.move(box.x+150,box.y+35,{steps:10});await page.mouse.up();
  await button("Save signature",dialog).click();
  await visible(dialog.getByText("Evidence complete",{exact:true}));
  await visible(dialog.getByText("Sealed · read only",{exact:true}));
  assert.equal(await dialog.locator("input[type=file]").count(),0);
  assert.equal(await dialog.locator("canvas").count(),0);
  await visible(dialog.locator("img").first());
  await screenshot(`${phase}-sealed`);
}
try {
  await page.goto(base+"/dashboard",{waitUntil:"networkidle"});
  await button("Quick Sign In — Builder Preview").click();
  await page.getByRole("button",{name:"Create Shipment / Load",exact:false}).first().click();
  await button("Start Freight Shipment").click();
  for(const [id,value] of Object.entries({commodity:"Test Cargo",freightWeightLbs:"1250",originStreet:"1 Test St",originCity:"Las Vegas",originState:"NV",destStreet:"2 Test St",destCity:"Phoenix",destState:"AZ",pickupDate:"2026-12-29",deliveryDate:"2026-12-30",rate:"800",loadedMiles:"300",deadheadMiles:"20"})) await page.locator(`#${id}`).fill(value);
  await page.locator("#truckId").selectOption("preview-truck-1");
  await page.locator("#driverId").selectOption("preview-driver-1");
  await button("Create & dispatch load").click();
  await visible(page.getByText("TEST-0001",{exact:true}).first());
  await button("Drivers & test sign-in").click();
  await button("Open driver workspace").click();
  await visible(page.getByRole("heading",{name:"My assigned transports"}));
  await visible(page.getByText("TEST-0001",{exact:true}));
  assert.equal(await page.getByRole("button",{name:"Create Shipment / Load"}).count(),0);
  await screenshot("driver-mobile-home");
  mark("assigned driver home, no owner-only creation action");
  await button("Start to pickup").click();
  await page.getByRole("button",{name:/Delivery evidence \(POD\)/}).click();
  await visible(page.getByText("unlock delivery evidence",{exact:false}));
  assert.equal(await page.getByRole("dialog").locator("input[type=file]").count(),0);
  await closeDrawer();
  mark("delivery evidence locked before pickup");
  await button("Complete pickup evidence").click(); await signPhase("pickup");
  await button("Picked up",page.getByRole("dialog")).click();
  await visible(button("Complete delivery evidence"));
  mark("pickup photo and handwritten test signature sealed, then picked up");
  await button("Return to operator").click();
  await button("Open driver workspace").click();
  await visible(button("Complete delivery evidence"));
  await button("Complete delivery evidence").click(); await signPhase("delivery");
  await button("Mark delivered",page.getByRole("dialog")).click();
  await visible(page.getByText("No active assignments",{exact:true}));
  mark("receiver evidence completes delivery and persists across local role switch");
  await button("Return to operator").click();
  await page.getByRole("button",{name:"Transports",exact:true}).first().click();
  await page.getByRole("button",{name:/Completed \(1\)/}).click();
  await page.getByRole("button",{name:/Pickup evidence \(BOL\)/}).click();
  await visible(page.getByText("Test Shipper",{exact:false}).first());
  await visible(page.getByText("Sealed · read only",{exact:true}));
  mark("operator sees original sealed evidence");
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  mark("no external, Firebase, fleet or operator API calls; no render errors or horizontal overflow");
} finally {await browser.close();}
