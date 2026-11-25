// Shared dispatch types and display helpers. No secrets, no Firebase. Pages and the server both use this.

export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DEFAULT_DAILY_CAPACITY = 4;
export const MIN_DAILY_CAPACITY = 1;
export const MAX_DAILY_CAPACITY = 20;
export const TRACKING_DAYS = 7;

export const JOB_STATUSES = ["confirmed", "picked_up", "in_transit", "delivered", "cancelled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export type DayState = "open" | "limited" | "booked";

export type AvailabilityDay = { date: string; state: DayState };

export type DriverProfile = {
  id: string;
  name: string;
  email: string;
  phone: string;
  carrier: string;
  truck: string;
  trailer: string;
  available: boolean;
  active: boolean;
};

export type OfferView = {
  id: string;
  reference: string;
  vehicle: string;
  pickupPlace: string;
  deliveryPlace: string;
  pickupDate: string;
  windowLabel: string;
  equipment: string;
  payLabel: string;
};

export type AssignedView = OfferView & {
  jobStatus: string;
  statusLabel: string;
  pickupStreet: string;
  deliveryStreet: string;
  pickupZip: string;
  deliveryZip: string;
  deliveryDate: string;
  deliveryWindowLabel: string;
  contactName: string;
  contactPhone: string;
  vin: string;
  latestUpdate: string;
  trackingUrl: string;
};

export type TrackingView = {
  reference: string;
  vehicle: string;
  status: string;
  statusLabel: string;
  latestUpdate: string;
  latestUpdateAt: string;
  pickupPlace: string;
  deliveryPlace: string;
  pickupWindow: string;
  deliveryWindow: string;
  hasReport: boolean;
};

export type InspectionPin = { id: string; x: number; y: number; kind: string; note: string };
export type InspectionPhoto = { id: string; label: string; key: string };
export type InspectionChecklistItem = { id: string; label: string; ok: boolean | null };

export type InspectionDraft = {
  phase: "pickup" | "delivery";
  arrivalNote: string;
  odometer: string;
  vin: string;
  keys: boolean;
  fuel: string;
  checklist: InspectionChecklistItem[];
  pins: InspectionPin[];
  photos: InspectionPhoto[];
  signerName: string;
  signed: boolean;
  signedAt: string | null;
  locationLabel: string;
  latitude: string;
  longitude: string;
  locationSource: "device" | "typed" | "";
  startedAt: string;
  updatedAt: string;
};

export const PHOTO_LABELS = ["Front", "Driver side", "Rear", "Passenger side", "Odometer", "Damage", "Other"] as const;

export function checklistFor(phase: "pickup" | "delivery"): InspectionChecklistItem[] {
  const shared = [
    ["exterior", "Exterior damage noted on the diagram"],
    ["interior", "Interior condition noted"],
    ["glass", "Glass intact, or chips marked"],
    ["tires", "Tires and wheels checked"],
    ["lights", "Lights checked"],
    ["items", phase === "pickup" ? "Personal items removed" : "Personal items returned"],
    ["keys", phase === "pickup" ? "Keys received" : "Keys returned"],
    ["fuel", "Fuel level recorded"],
  ];
  return shared.map(([id, label]) => ({ id: id ?? "", label: label ?? "", ok: null }));
}

export function emptyInspection(phase: "pickup" | "delivery", now = new Date().toISOString()): InspectionDraft {
  return {
    phase,
    arrivalNote: "",
    odometer: "",
    vin: "",
    keys: false,
    fuel: "",
    checklist: checklistFor(phase),
    pins: [],
    photos: [],
    signerName: "",
    signed: false,
    signedAt: null,
    locationLabel: "",
    latitude: "",
    longitude: "",
    locationSource: "",
    startedAt: now,
    updatedAt: now,
  };
}

export function jobStatusLabel(status: string): string {
  if (status === "picked_up") return "Picked Up";
  if (status === "in_transit") return "In Transit";
  if (status === "delivered") return "Delivered";
  if (status === "cancelled") return "Cancelled";
  return "Confirmed";
}

export function vehicleLine(year: number, make: string, model: string): string {
  return [year || "", make, model].filter((part) => part !== "" && part !== 0).join(" ");
}

export function formatMoney(cents: number): string {
  if (!Number.isFinite(cents) || cents <= 0) return "Pay not set";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export function formatClock(value: string): string {
  if (!TIME_PATTERN.test(value)) return "";
  const [h, m] = value.split(":").map(Number);
  if (h === undefined || m === undefined) return "";
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function windowLabel(start: string, end: string): string {
  const a = formatClock(start);
  const b = formatClock(end);
  if (a && b) return `${a} – ${b}`;
  if (a) return `From ${a}`;
  if (b) return `By ${b}`;
  return "Window not set";
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

export function eachDate(from: string, to: string): string[] {
  const days: string[] = [];
  let cursor = from;
  while (cursor <= to && days.length < 62) {
    days.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return days;
}

export function monthGrid(year: number, month: number): Array<{ iso: string; inMonth: boolean }> {
  const first = new Date(year, month, 1);
  const start = new Date(first);
  start.setDate(1 - first.getDay());
  const cells: Array<{ iso: string; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i++) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    cells.push({ iso, inMonth: date.getMonth() === month });
  }
  return cells;
}
