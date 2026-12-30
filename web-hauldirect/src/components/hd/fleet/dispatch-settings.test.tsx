import {renderToStaticMarkup} from "react-dom/server";
import {describe,it,expect} from "vitest";
import {AppearanceButton,PreviewAppearanceProvider} from "@/components/hd/appearance";
import {EditShipmentButton,DispatchEditForm} from "./dispatch-edit";
import {emptySignoff} from "@/lib/fleet";
import type {FleetLoad} from "@/lib/fleet";

const load={id:"test",reference:"TEST-001",status:"booked",pickup:emptySignoff(),delivery:emptySignoff(),invoiceId:"",pickupDate:"2026-12-30",deliveryDate:"2026-12-31",originCity:"Las Vegas",destCity:"Henderson"} as FleetLoad;
describe("dispatch edit and appearance entrypoints",()=>{
  it("renders the owner pencil in both supported languages, not for drivers or delivered loads",()=>{
    const html=(owner:boolean,lang:"en"|"es",record=load)=>renderToStaticMarkup(<EditShipmentButton owner={owner} lang={lang} load={record} onEdit={()=>{}}/>);
    expect(html(true,"en")).toContain("Edit shipment TEST-001");
    expect(html(true,"es")).toContain("Editar envío TEST-001");
    expect(html(false,"en")).toBe("");
    expect(html(true,"en",{...load,status:"delivered"})).toBe("");
  });
  it("renders prefilled appointment fields and disables locked route details",()=>{
    const html=renderToStaticMarkup(<DispatchEditForm load={{...load,status:"in_transit"}} lang="en" act={async()=>true} onDone={()=>{}}/>);
    expect(html).toContain("Save shipment changes");
    expect(html).toContain("2026-12-31");
    expect(html).toMatch(/<input[^>]*id="edit-originCity"[^>]*disabled|<input[^>]*disabled[^>]*id="edit-originCity"/);
  });
  it("exposes Settings in the disconnected review without authentication or an appearance API",()=>{
    expect(renderToStaticMarkup(<AppearanceButton/>)).toBe("");
    expect(renderToStaticMarkup(<PreviewAppearanceProvider><AppearanceButton/></PreviewAppearanceProvider>)).toContain("Settings");
    expect(renderToStaticMarkup(<PreviewAppearanceProvider><AppearanceButton lang="es"/></PreviewAppearanceProvider>)).toContain("Configuración");
  });
});
