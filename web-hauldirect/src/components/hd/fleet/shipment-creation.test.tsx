import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WorkspaceNav } from "./workspace";
import { LoadForm, translator, UnitForm } from "./forms";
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
function form(count: number, lang: Lang = "en") {
  const data = snapshot(count);
  return renderToStaticMarkup(<LoadForm snapshot={data} trucks={data.units} single={count < 2} t={translator(lang)} act={act} onDone={noop} lang={lang} />);
}
describe("shipment creation entry and equipment setup", () => {
  it("shows an explicit bilingual creation action for operators, not driver-only accounts", () => {
    const nav = (owner: boolean, lang: Lang) => renderToStaticMarkup(<WorkspaceNav view="dispatch" owner={owner} lang={lang} onView={noop} onNew={noop} requests={0} />);
    expect(nav(true, "en")).toContain("Create Shipment / Load");
    expect(nav(true, "es")).toContain("Crear envío / carga");
    expect(nav(false, "en")).not.toContain("Create Shipment / Load");
    expect(nav(false, "es")).not.toContain("Crear envío / carga");
  });
  it("renders actual shipment fields even before equipment is registered", () => {
    const html = form(0);
    expect(html).toContain("Start your shipment now");
    for (const id of ["vin","originCity","destCity","pickupDate","deliveryDate","rate","loadedMiles"]) expect(html).toContain('id="' + id + '"');
    expect(html.match(/<button[^>]*>Create &amp; dispatch load<\/button>/)?.[0]).toContain(' disabled=""');
    expect(html).toContain("Add a truck above");
  });
  it("does not require a separate driver or trailer for solo operation", () => {
    const html = form(1);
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
  it("inline truck setup cannot accidentally create a trailer", () => {
    const html = renderToStaticMarkup(<UnitForm snapshot={snapshot(0)} fixedKind kind="truck" t={translator("en")} act={act} onDone={noop} />);
    expect(html).not.toContain('id="kind"');
    expect(html).toContain('id="unitNumber"');
    expect(html).toContain('id="unitDriver"');
  });
});
