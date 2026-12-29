import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DriverHome } from "./driver-home";
import { builderSnapshot, builderAction } from "@/lib/builder-preview";
import { sampleDriver, previewRoster, previewDriverView } from "@/lib/builder-drivers";
import type { FleetSnapshot } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";
const driver = sampleDriver();
const freight={action:"createLoad",shipmentKind:"freight",commodity:"Assigned cargo",freightCategory:"general",freightWeightLbs:"1000",originStreet:"Pickup test street",originCity:"Las Vegas",originState:"NV",destStreet:"Delivery test street",destCity:"Phoenix",destState:"AZ",pickupDate:"2026-12-29",deliveryDate:"2026-12-30",rateCents:80000,loadedMiles:300,deadheadMiles:20,truckId:"preview-truck-1",equipment:"hotshot",driverId:driver.id};
const all=builderAction(builderAction(previewRoster(builderSnapshot(),[driver]),freight),{...freight,driverId:"owner",commodity:"Private unassigned"});
const view=()=>previewDriverView(all,[driver],driver.id);
const render=(data:FleetSnapshot,lang:Lang="en")=>renderToStaticMarkup(<DriverHome data={data} lang={lang} onView={()=>{}} onEvidence={()=>{}} onAdvance={async()=>true} busyId=""/>);
describe("driver-first home",()=>{
  it("shows assigned transport and next pickup without operator controls even if data includes an unassigned record",()=>{
    const html=render({...view(),loads:all.loads});
    expect(html).toContain("My assigned transports");expect(html).toContain("Assigned cargo");expect(html).toContain("Pickup test street");expect(html).toContain("Start to pickup");
    expect(html).not.toContain("Private unassigned");expect(html).not.toContain("Create Shipment");expect(html).not.toContain("Invoice");
  });
  it("shows stage-specific evidence next action in English and Spanish",()=>{
    const data=view();data.loads[0]={...data.loads[0],status:"en_route"};
    expect(render(data)).toContain("Complete pickup evidence");
    data.loads[0]={...data.loads[0],status:"in_transit"};
    const html=render(data,"es");expect(html).toContain("Completar evidencia de entrega");expect(html).toContain("Delivery test street");expect(html).toContain("Mis transportes asignados");
  });
  it("shows completed count and empty assignment state without reopening delivered loads",()=>{
    const data=view();data.loads[0]={...data.loads[0],status:"delivered"};
    const html=render(data);expect(html).toContain("No active assignments");expect(html).not.toContain("Mark delivered");
  });
});
