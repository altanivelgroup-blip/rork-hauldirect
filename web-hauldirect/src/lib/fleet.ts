// Shared shapes for the Shipper & Self-Dispatch dashboard. The iOS app decodes the same JSON.

import type { EquipmentDetails } from "@/lib/equipment-profile";
import type { CarrierProfile, Contact, Invoice, Lead, Sending } from "@/lib/billing";

export const EQUIPMENT = ["wedge3", "gooseneck40", "hotshot", "dryvan", "semi"] as const;
export type Equipment = (typeof EQUIPMENT)[number];

export const LOAD_STATUSES = ["booked", "en_route", "in_transit", "delivered"] as const;
export type LoadStatus = (typeof LOAD_STATUSES)[number];

export const OWNER_DRIVER = "owner";

export type Phase = "pickup" | "delivery";
export type SignoffPhoto = { id: string; key: string; by: string; at: string };
export type Signoff = { photos: SignoffPhoto[]; signerName: string; signedAt: string; signatureKey: string; photoConfirmedAt?: string; photoConfirmedBy?: string };

export type FleetUnit = {
  id: string;
  kind: "truck" | "trailer";
  unitNumber: string;
  specs: string;
  status: "available" | "maintenance";
  driverId: string;
  onLoad: boolean;
  details?: EquipmentDetails;
  revision?: string;
};

export type FleetLoad = {
  id: string;
  reference: string;
  // Optional transport details; old web and native loads remain compatible.
  originBusiness?: string;
  originStreet?: string;
  originZip?: string;
  originContactName?: string;
  originContactPhone?: string;
  destBusiness?: string;
  destStreet?: string;
  destZip?: string;
  destContactName?: string;
  destContactPhone?: string;
  vehicleTrim?: string;
  vehicleBody?: string;
  vehicleDrive?: string;
  vehicleColor?: string;
  odometer?: string;
  vehicleCondition?: string;
  transportNotes?: string;
  originCity: string;
  originState: string;
  destCity: string;
  destState: string;
  pickupDate: string;
  pickupStart: string;
  pickupEnd: string;
  deliveryDate: string;
  deliveryStart: string;
  deliveryEnd: string;
  equipment: Equipment;
  vin: string;
  year: string;
  make: string;
  model: string;
  commodity: string;
  // Additive web shipment details; legacy/native records can omit them.
  shipmentKind?: "auto" | "freight";
  freightCategory?: string;
  freightWeightLbs?: number;
  freightLengthIn?: number;
  freightWidthIn?: number;
  freightHeightIn?: number;
  freightPieces?: number;
  freightPallets?: number;
  freightLoadValue?: number;
  rateCents: number;
  loadedMiles: number;
  deadheadMiles: number;
  truckId: string;
  driverId: string;
  status: LoadStatus;
  contact: Contact;
  invoiceId: string;
  pickup: Signoff;
  delivery: Signoff;
};

// The server returns active drivers only; older snapshots omit the explicit flag.
export type FleetDriver = { id: string; name: string; active?: boolean };

export type FleetKpis = {
  activeLoads: number;
  availableTrucks: number;
  gross30Cents: number;
  avgRatePerMileCents: number;
};

export type FleetSnapshot = {
  equipmentVersion?: 1;
  documentsVersion?: 1;
  me: { role: "owner" | "driver"; driverId: string; name: string };
  units: FleetUnit[];
  loads: FleetLoad[];
  drivers: FleetDriver[];
  kpis: FleetKpis | null;
  invoices: Invoice[];
  leads: Lead[];
  profile: CarrierProfile | null;
  sending: Sending;
};

export function emptySignoff(): Signoff {
  return { photos: [], signerName: "", signedAt: "", signatureKey: "" };
}

export function ratePerMileCents(load: Pick<FleetLoad, "rateCents" | "loadedMiles" | "deadheadMiles">): number {
  const miles = load.loadedMiles + load.deadheadMiles;
  return miles > 0 ? Math.round(load.rateCents / miles) : 0;
}

export function money(cents: number, decimals = 0): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}
