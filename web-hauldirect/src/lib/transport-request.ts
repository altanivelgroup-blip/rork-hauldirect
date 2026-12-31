import { z } from "zod";

// One schema for the public form and the server endpoint, so both reject the same input.

export const FIREBASE_PROJECT_ID = "hauldirect-16e5a";

const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;
const ZIP_PATTERN = /^\d{5}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const MIN_VEHICLE_YEAR = 1950;
export function maxVehicleYear(): number {
  return new Date().getFullYear() + 1;
}

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

// Today's date as YYYY-MM-DD in the visitor's own time zone (the browser) or UTC (the server).
export function isoDate(date: Date, utc = false): string {
  const y = utc ? date.getUTCFullYear() : date.getFullYear();
  const m = (utc ? date.getUTCMonth() : date.getMonth()) + 1;
  const d = utc ? date.getUTCDate() : date.getDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function earliestAllowedPickup(): string {
  // One day of slack so a visitor whose local date is behind UTC is never refused.
  return isoDate(new Date(Date.now() - 36 * 60 * 60 * 1000), true);
}

function latestAllowedPickup(): string {
  return isoDate(new Date(Date.now() + 366 * 24 * 60 * 60 * 1000), true);
}

export const transportRequestSchema = z.object({
  vehicleYear: z
    .string()
    .regex(/^\d{4}$/, "Choose the vehicle year")
    .refine((y) => Number(y) >= MIN_VEHICLE_YEAR && Number(y) <= maxVehicleYear(), "Choose the vehicle year"),
  vehicleMake: z.string().trim().min(1, "Enter the make").max(40, "Keep the make under 40 characters"),
  vehicleModel: z.string().trim().min(1, "Enter the model").max(60, "Keep the model under 60 characters"),
  vin: z
    .string()
    .trim()
    .refine((v) => v === "" || VIN_PATTERN.test(v.toUpperCase()), "A VIN is 17 letters and numbers (no I, O or Q)"),
  pickupZip: z.string().trim().regex(ZIP_PATTERN, "Enter a 5-digit ZIP code"),
  deliveryZip: z.string().trim().regex(ZIP_PATTERN, "Enter a 5-digit ZIP code"),
  pickupDate: z
    .string()
    .regex(DATE_PATTERN, "Choose a pickup date")
    .refine((d) => d >= earliestAllowedPickup(), "Choose today or a later date")
    .refine((d) => d <= latestAllowedPickup(), "Choose a date within the next 12 months"),
  contactName: z.string().trim().min(2, "Enter your full name").max(80, "Keep your name under 80 characters"),
  contactPhone: z
    .string()
    .trim()
    .refine((v) => digitsOnly(v).length >= 10 && digitsOnly(v).length <= 15, "Enter a phone number we can call"),
  contactEmail: z.email("Enter a valid email address").max(120, "Keep the email under 120 characters"),
});

export type TransportRequestInput = z.infer<typeof transportRequestSchema>;

// A submitted request as the operator dashboard receives it.
export type TransportRequestRecord = {
  id: string;
  reference: string;
  status: string;
  jobStatus?: string;
  vehicleYear: number;
  vehicleMake: string;
  vehicleModel: string;
  vin: string | null;
  pickupZip: string;
  pickupPlace: string | null;
  deliveryZip: string;
  deliveryPlace: string | null;
  pickupDate: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
};

// Request lifecycle. A customer's request starts as "new"; an operator confirms or declines it.
// Driver offers and assignments come later, on top of "confirmed".
export const REQUEST_DECISIONS = ["confirmed", "declined"] as const;
export type RequestDecision = (typeof REQUEST_DECISIONS)[number];

export type DecisionResponse =
  | { ok: true; id: string; status: RequestDecision; decidedAt: string; decidedBy: string }
  | { ok: false; error: string; code?: string; status?: string };

export type SubmitResponse =
  | { ok: true; mode: "live" | "demo"; reference: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export type PublicConfig = {
  // "live": submissions are written to Firestore by the server. "demo": the server is not connected yet.
  mode: "live" | "demo";
  firebase: { apiKey: string; authDomain: string; projectId: string } | null;
};

export function formatPhone(value: string): string {
  const d = digitsOnly(value);
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 11 && d.startsWith("1")) return `+1 (${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  return value;
}

export function formatPickupDate(iso: string, style: "short" | "long" = "long", lang: "en" | "es" = "en"): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(lang === "es" ? "es-US" : "en-US", {
    weekday: style === "long" ? "short" : undefined,
    month: "short",
    day: "numeric",
    year: style === "long" ? "numeric" : undefined,
  });
}
