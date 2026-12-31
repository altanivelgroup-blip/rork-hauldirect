import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { User } from "firebase/auth";
import { emptySignoff } from "@/lib/fleet";
import type { FleetLoad, LoadStatus, Phase } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";
import { EvidenceActions } from "./evidence";
import { LoadActions } from "./dashboard";
import { SignoffSection, translator } from "./forms";

const user = { uid:"fixture" } as User;
const photo = {id:"photo", key:"private/photo.jpg", by:"test@example.invalid", at:"2026-12-28T12:00:00Z"};
const complete = { photos:[photo], signerName:"Site representative", signedAt:"2026-12-28T12:05:00Z", signatureKey:"private/signature.png" };
const makeLoad = (status: LoadStatus, pickup = emptySignoff(), delivery = emptySignoff()) => ({id:"test",reference:"HD-TEST",status,pickup,delivery} as FleetLoad);
const noop = () => {};
const panel = (load: FleetLoad, phase: Phase, lang: Lang = "en") => renderToStaticMarkup(<SignoffSection user={user} load={load} phase={phase} lang={lang} t={translator(lang)} onSnapshot={noop}/>);
const actions = (load: FleetLoad, lang: Lang = "en") => renderToStaticMarkup(<LoadActions load={load} owner={true} t={translator(lang)} lang={lang} act={async () => true} busyId="" onSignoff={noop} onInvoice={noop}/>);

describe("pickup and delivery evidence controls", () => {
  it("exposes both actions and actual stored photo counts in the shipment row", () => {
    const html = renderToStaticMarkup(<EvidenceActions load={makeLoad("in_transit",complete)} lang="en" onOpen={noop}/>);
    for (const value of ["Pickup evidence (BOL)","Delivery evidence (POD)","1 photo","0 photos","Signed","Signature pending"]) expect(html).toContain(value);
  });
  it("shows camera and gallery before signature, with no signature canvas until a photo is saved", () => {
    const html = panel(makeLoad("en_route"), "pickup");
    expect(html).toContain('capture="environment"');
    expect(html).toContain('multiple=""');
    expect(html).toContain("Confirm evidence complete");
    expect(html).not.toContain("<canvas");
  });
  it("requires explicit confirmation before displaying the pickup signature pad", () => {
    const pending = panel(makeLoad("en_route",{...emptySignoff(),photos:[photo]}),"pickup");
    expect(pending).toContain("Confirm evidence complete");
    expect(pending).not.toContain("<canvas");
    const html = panel(makeLoad("en_route",{...emptySignoff(),photos:[photo],photoConfirmedAt:"2026-12-28T12:02:00Z",photoConfirmedBy:"test@example.invalid"}),"pickup");
    expect(html).toContain("Pickup shipper / dealer name");
    expect(html).toContain("<canvas");
    expect(html).toContain("Save signature");
    expect(html).not.toContain("Delivery receiver name");
  });
  it("locks the delivery panel until pickup is completed", () => {
    const html = panel(makeLoad("en_route"),"delivery");
    expect(html).toContain("unlock delivery evidence");
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain("<canvas");
  });
  it("offers Spanish delivery photos and the receiver signature after transit", () => {
    const html = panel(makeLoad("in_transit",complete,{...emptySignoff(),photos:[photo],photoConfirmedAt:"2026-12-28T12:02:00Z",photoConfirmedBy:"test@example.invalid"}),"delivery","es");
    expect(html).toContain("Firma de quien recibe");
    expect(html).toContain("Nombre de quien recibe");
    expect(html).toContain("Evidencia fotográfica confirmada");
    expect(html).not.toContain('type="file"');
    expect(html).toContain("Guardar firma");
    expect(html).not.toContain("embarcador / concesionario");
  });
  it("signed phase is read-only and complete with saved evidence", () => {
    const html = panel(makeLoad("in_transit",complete), "pickup");
    expect(html).toContain("Evidence complete");
    expect(html).toContain("Site representative");
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain("<canvas");
  });
  it("routes the advance action to evidence until the required phase is complete", () => {
    expect(actions(makeLoad("booked"))).toContain("Start to pickup");
    expect(actions(makeLoad("en_route"))).toContain("Complete pickup evidence");
    expect(actions(makeLoad("en_route",complete))).toContain("Picked up");
    expect(actions(makeLoad("in_transit",complete))).toContain("Complete delivery evidence");
    expect(actions(makeLoad("in_transit",complete,complete))).toContain("Mark delivered");
    expect(actions(makeLoad("in_transit",complete),"es")).toContain("Completar evidencia de entrega");
  });
});
