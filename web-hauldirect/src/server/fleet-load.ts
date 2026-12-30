import { EQUIPMENT, LOAD_STATUSES, emptySignoff } from "@/lib/fleet";
import type { FleetLoad, Phase, Signoff } from "@/lib/fleet";
import type { Contact } from "@/lib/billing";
import { flag, num, str } from "@/server/store";
import type { FsDoc } from "@/server/store";

export function contactOf(doc: FsDoc): Contact {
  return {
    name: str(doc, "contactName"),
    email: str(doc, "contactEmail"),
    phone: str(doc, "contactPhone"),
    lang: str(doc, "contactLang") === "es" ? "es" : "en",
    autoSend: flag(doc, "autoSend"),
  };
}

export function signoffs(doc: FsDoc): Record<Phase, Signoff> {
  try {
    const raw = JSON.parse(str(doc, "signoffsJson") || "{}") as Partial<Record<Phase, Signoff>>;
    return { pickup: { ...emptySignoff(), ...raw.pickup }, delivery: { ...emptySignoff(), ...raw.delivery } };
  } catch (error) {
    console.error("bad signoffsJson", doc.id, error);
    return { pickup: emptySignoff(), delivery: emptySignoff() };
  }
}

export function toLoad(doc: FsDoc): FleetLoad {
  const s = (key: string) => str(doc, key);
  return {
    id: doc.id,
    reference: s("reference"),
    originBusiness: s("originBusiness"),
    originStreet: s("originStreet"),
    originZip: s("originZip"),
    originContactName: s("originContactName"),
    originContactPhone: s("originContactPhone"),
    destBusiness: s("destBusiness"),
    destStreet: s("destStreet"),
    destZip: s("destZip"),
    destContactName: s("destContactName"),
    destContactPhone: s("destContactPhone"),
    vehicleTrim: s("vehicleTrim"),
    vehicleBody: s("vehicleBody"),
    vehicleDrive: s("vehicleDrive"),
    vehicleColor: s("vehicleColor"),
    odometer: s("odometer"),
    vehicleCondition: s("vehicleCondition"),
    transportNotes: s("transportNotes"),
    originCity: s("originCity"),
    originState: s("originState"),
    destCity: s("destCity"),
    destState: s("destState"),
    pickupDate: s("pickupDate"),
    pickupStart: s("pickupStart"),
    pickupEnd: s("pickupEnd"),
    deliveryDate: s("deliveryDate"),
    deliveryStart: s("deliveryStart"),
    deliveryEnd: s("deliveryEnd"),
    equipment: EQUIPMENT.find((e) => e === s("equipment")) ?? "wedge3",
    vin: s("vin"),
    year: s("year"),
    make: s("make"),
    model: s("model"),
    commodity: s("commodity"),
    ...(s("shipmentKind") === "auto" ? { shipmentKind: "auto" as const } : s("shipmentKind") === "freight" ? {
      shipmentKind: "freight" as const, freightCategory: s("freightCategory"),
      freightWeightLbs: num(doc, "freightWeightLbs"), freightLengthIn: num(doc, "freightLengthIn"),
      freightWidthIn: num(doc, "freightWidthIn"), freightHeightIn: num(doc, "freightHeightIn"),
      freightPieces: num(doc, "freightPieces"), freightPallets: num(doc, "freightPallets"), freightLoadValue: num(doc, "freightLoadValue"),
    } : {}),
    rateCents: num(doc, "rateCents"),
    loadedMiles: num(doc, "loadedMiles"),
    deadheadMiles: num(doc, "deadheadMiles"),
    truckId: s("truckId"),
    driverId: s("driverId"),
    status: LOAD_STATUSES.find((v) => v === s("status")) ?? "booked",
    contact: contactOf(doc),
    invoiceId: s("invoiceId"),
    ...signoffs(doc),
  };
}
