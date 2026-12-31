import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
// Static markup test: routing is outside the scope of these role/label checks.
vi.mock("@tanstack/react-router", async (original) => ({ ...(await original<typeof import("@tanstack/react-router")>()), Link: ({to,children}:{to:string;children:ReactNode}) => <a href={to}>{children}</a> }));
import { WorkspaceNav } from "./workspace";
import { LoadForm, translator, UnitForm } from "./forms";
import { ShipmentTypePicker } from "./shipment-workspace";
import type { ShipmentKind } from "@/lib/shipment-creation";
import { contactValues } from "./billing";
import type { FleetSnapshot, FleetUnit } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";

const truck = (id: string): FleetUnit => ({ id, kind: "truck", unitNumber: id, specs: "", status: "available", driverId: "owner", onLoad: false });
const snapshot = (count: number): FleetSnapshot => ({
  me: {role: "owner", driverId: "owner", name: "Test Operator"},
  units: Array.from({length: count}, (_, i) => truck("T" + (i + 1))),
  loads: [], drivers: [], kpis: null, invoices: [], leads: [], profile: null,
  sending: { email: false, sms: false },
});
const noop = () => {};
const act = async () => true;
function form(count: number, lang: Lang = "en", kind: ShipmentKind = "auto", complete = false) {
  const data = snapshot(count);
  return renderToStaticMarkup(<LoadForm kind={kind} draft={complete ? { values: { shipmentKind:kind, vin:"1HGCM82633A004352",year:"2003",make:"Honda",model:"Accord",originStreet:"Test street",originCity:"Las Vegas",originState:"NV",destStreet:"Test street",destCity:"Henderson",destState:"NV",pickupDate:"2026-12-28",deliveryDate:"2026-12-29",rate:"100",loadedMiles:"20",equipment:"wedge3" }, contact:contactValues(),updatedAt:"fixture" } : undefined} snapshot={data} trucks={data.units} single={count < 2} t={translator(lang)} act={act} onDone={noop} lang={lang} />);
}
describe("shipment creation entry and equipment setup", () => {
  it("shows an explicit bilingual creation action for operators, not driver-only accounts", () => {
    const nav = (owner: boolean, lang: Lang) => renderToStaticMarkup(<WorkspaceNav view="dispatch" owner={owner} lang={lang} onView={noop} onNew={noop} requests={0} />);
    expect(nav(true, "en")).toContain("Create Shipment");
    expect(nav(true, "en")).toContain('href="/operator/schedule"');
    expect(nav(true, "es")).toContain("Crear envío");
    expect(nav(false, "en")).not.toContain("Create Shipment");
    expect(nav(false, "es")).not.toContain("Crear envío");
  });
  it("renders actual shipment fields even before equipment is registered", () => {
    const html = form(0);
    expect(html).toContain("Start your shipment now");
    for (const id of ["vin","originCity","destCity","pickupDate","deliveryDate","rate","loadedMiles"]) expect(html).toContain('id="' + id + '"');
    expect(html.match(/<button[^>]*>Create &amp; dispatch load<\/button>/)?.[0]).toContain(' disabled=""');
    expect(html).toContain("Add a truck before dispatching");
  });
  it("does not require a separate driver or trailer for solo operation", () => {
    const html = form(1, "en", "auto", true);
    expect(html).not.toContain("Start your shipment now");
    expect(html).not.toContain('id="truckId"');
    expect(html).not.toContain('id="driverId"');
    const submit = html.match(/<button[^>]*>Create &amp; dispatch load<\/button>/)?.[0];
    expect(submit).toBeDefined();
    expect(submit).not.toContain(' disabled=""');
  });
  it("offers all fleet trucks and assignment for 2–5 trucks", () => {
    for (const count of [2, 5]) {
      const html = form(count);
      expect(html).toContain('id="truckId"');
      expect(html).toContain('id="driverId"');
      for (let i = 1; i <= count; i++) expect(html).toContain('value="T' + i + '"');
    }
  });
  it("renders Spanish shipment and setup actions", () => {
    const html = form(0, "es");
    expect(html).toContain("Empieza tu envío ahora");
    expect(html).toContain("Agregar camión");
    expect(html).toContain("Crear y despachar carga");
  });
  it("offers dedicated full-page Auto and Freight choices in both languages", () => {
    const en = renderToStaticMarkup(<ShipmentTypePicker lang="en" onChoose={noop}/>);
    const es = renderToStaticMarkup(<ShipmentTypePicker lang="es" onChoose={noop}/>);
    expect(en).toContain("Start Auto Shipment"); expect(en).toContain("Start Freight Shipment");
    expect(es).toContain("Crear envío de vehículos"); expect(es).toContain("Crear envío de carga");
  });
  it("renders freight fields without the VIN or vehicle inputs", () => {
    const html = form(1,"en","freight");
    for (const id of ["commodity","freightWeightLbs","freightLengthIn","freightWidthIn","freightHeightIn","freightPieces","freightPallets"]) expect(html).toContain('id="'+id+'"');
    expect(html).not.toContain('id="vin"'); expect(html).not.toContain('id="year"');
    expect(html).toContain("Dispatch readiness"); expect(html).toContain("Revenue per total mile");
  });
  it("blocks incomplete shipments even with a truck registered", () => {
    const html = form(1);
    expect(html.match(/<button[^>]*>Create &amp; dispatch load<\/button>/)?.[0]).toContain(' disabled=""');
  });
  it("inline truck setup cannot accidentally create a trailer", () => {
    const html = renderToStaticMarkup(<UnitForm snapshot={snapshot(0)} fixedKind kind="truck" t={translator("en")} act={act} onDone={noop} />);
    expect(html).not.toContain('id="kind"');
    expect(html).toContain('id="unitNumber"');
    expect(html).toContain('id="unitDriver"');
  });
});
