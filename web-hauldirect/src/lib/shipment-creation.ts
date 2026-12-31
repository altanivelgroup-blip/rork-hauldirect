import { EQUIPMENT, OWNER_DRIVER } from "@/lib/fleet";
import type { FleetLoad, FleetSnapshot, FleetUnit } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";

export type ShipmentKind = "auto" | "freight";
export type ShipmentValues = Record<string, string>;
export const FREIGHT_CATEGORIES = [
  ["general", "General freight", "Carga general"], ["building", "Building materials", "Materiales de construcción"],
  ["machinery", "Machinery", "Maquinaria"], ["equipment", "Equipment", "Equipo"],
  ["agriculture", "Agriculture", "Agricultura"], ["industrial", "Industrial parts", "Piezas industriales"],
  ["steel", "Steel", "Acero"], ["lumber", "Lumber", "Madera"], ["container", "Container", "Contenedor"],
  ["mixed", "Mixed load", "Carga mixta"], ["other", "Other", "Otro"],
] as const;
export const FREIGHT_NUMBERS = [
  ["freightWeightLbs", "Weight (lb)", "Peso (lb)", 200000],
  ["freightLengthIn", "Length (in)", "Largo (pulg.)", 1200],
  ["freightWidthIn", "Width (in)", "Ancho (pulg.)", 1200],
  ["freightHeightIn", "Height (in)", "Altura (pulg.)", 1200],
  ["freightPieces", "Piece count", "Número de piezas", 100000],
  ["freightPallets", "Pallet count", "Número de tarimas", 100000],
  ["freightLoadValue", "Declared load value ($)", "Valor declarado ($)", 100000000],
] as const;
export const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;
export const kindOf = (value: unknown): ShipmentKind | null => value === "auto" || value === "freight" ? value : null;
export const w = (lang: Lang, en: string, es: string) => lang === "es" ? es : en;

export function loadAssignment(values: ShipmentValues, trucks: FleetUnit[], snapshot: FleetSnapshot, single: boolean) {
  const truckId = single ? trucks[0]?.id ?? "" : values.truckId ?? "";
  const truck = trucks.find(u => u.id === truckId);
  const driverId = single ? truck?.driverId || OWNER_DRIVER : values.driverId ?? "";
  return { truckId, driverId, truckOK: Boolean(truck && truck.status !== "maintenance"), driverOK: driverId === OWNER_DRIVER || snapshot.drivers.some(d => d.id === driverId && d.active !== false) };
}

export function shipmentNumbers(v: ShipmentValues) {
  return { rateCents: Math.round(Number(v.rate || 0) * 100), loadedMiles: Number(v.loadedMiles || 0), deadheadMiles: Number(v.deadheadMiles || 0) };
}

export function validWhole(value: number, min: number, max: number) {
  return Number.isInteger(value) && value >= min && value <= max;
}
export function readiness(v: ShipmentValues, kind: ShipmentKind, lang: Lang, assignment: ReturnType<typeof loadAssignment>) {
  const label = (en: string, es: string) => w(lang, en, es);
  const { rateCents, loadedMiles, deadheadMiles } = shipmentNumbers(v);
  const present = (key: string) => Boolean(v[key]?.trim());
  const date = (key: string) => /^\d{4}-\d{2}-\d{2}$/.test(v[key] ?? "");
  const state = (key: string) => /^[A-Z]{2}$/i.test(v[key]?.trim() ?? "");
  const rows = [
    { label: label("Pickup street, city and state", "Dirección, ciudad y estado de recogida"), ok: present("originStreet") && present("originCity") && state("originState") },
    { label: label("Delivery street, city and state", "Dirección, ciudad y estado de entrega"), ok: present("destStreet") && present("destCity") && state("destState") },
    { label: label("Pickup and delivery dates", "Fechas de recogida y entrega"), ok: date("pickupDate") && date("deliveryDate") && v.deliveryDate >= v.pickupDate },
    kind === "auto"
      ? { label: label("VIN, year, make and model", "VIN, año, marca y modelo"), ok: VIN_PATTERN.test(v.vin?.toUpperCase() ?? "") && /^\d{4}$/.test(v.year ?? "") && present("make") && present("model") }
      : { label: label("Commodity and weight", "Mercancía y peso"), ok: present("commodity") && FREIGHT_CATEGORIES.some(([key]) => key === v.freightCategory) && validWhole(Number(v.freightWeightLbs), 1, 200000) && FREIGHT_NUMBERS.slice(1).every(([key,,,max]) => !present(key) || validWhole(Number(v[key]), 0, max)) },
    { label: label("Equipment selected", "Equipo seleccionado"), ok: EQUIPMENT.some(e => e === v.equipment) },
    { label: label("Revenue and mileage", "Ingresos y millas"), ok: validWhole(rateCents, 1, 100000000) && validWhole(loadedMiles, 1, 20000) && validWhole(deadheadMiles, 0, 20000) },
    { label: label("Truck and driver assigned", "Camión y conductor asignados"), ok: assignment.truckOK && assignment.driverOK },
  ];
  return rows;
}

// A draft can retain fields from either mode, but the payload must never include
// hidden cargo details from the other mode.
export function shipmentPayload(v: ShipmentValues, kind: ShipmentKind) {
  const result: ShipmentValues = { ...v, shipmentKind: kind };
  if (kind === "freight") {
    for (const key of ["vin", "year", "make", "model", "vehicleTrim", "vehicleBody", "vehicleDrive", "vehicleColor", "odometer", "vehicleCondition"]) delete result[key];
  } else {
    for (const key of ["commodity", "freightCategory", ...FREIGHT_NUMBERS.map(([key]) => key)]) delete result[key];
  }
  return result;
}

// Only real, recorded measurements; never fill missing dimensions with zero.
export function freightSummary(load: FleetLoad, lang: Lang): string {
  if (load.shipmentKind !== "freight") return "";
  const units = lang === "es" ? "lb" : "lb";
  const number = new Intl.NumberFormat(lang === "es" ? "es-US" : "en-US");
  const category = FREIGHT_CATEGORIES.find(([key]) => key === load.freightCategory);
  return [
    category ? w(lang, category[1], category[2]) : "",
    load.freightWeightLbs ? number.format(load.freightWeightLbs) + " " + units : "",
    [load.freightLengthIn, load.freightWidthIn, load.freightHeightIn].every(x => x && x > 0)
      ? [load.freightLengthIn, load.freightWidthIn, load.freightHeightIn].join(" × ") + " in" : "",
    load.freightPieces ? number.format(load.freightPieces) + " " + w(lang,"pieces","piezas") : "",
    load.freightPallets ? number.format(load.freightPallets) + " " + w(lang,"pallets","tarimas") : "",
  ].filter(Boolean).join(" · ");
}
