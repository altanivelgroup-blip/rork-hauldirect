import { DATE_PATTERN, MAX_DAILY_CAPACITY, MIN_DAILY_CAPACITY, TIME_PATTERN } from "@/lib/haul";
import { digitsOnly } from "@/lib/transport-request";
import type { OperatorJobInput } from "@/server/dispatch";
import { DispatchError } from "@/server/dispatch";

const ZIP = /^\d{5}$/;
const VIN = /^[A-HJ-NPR-Z0-9]{17}$/;

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > 80_000) throw new DispatchError("That request is too large.", "invalid", 413);
  try {
    const body = (await request.json()) as unknown;
    if (typeof body !== "object" || body === null) throw new Error("not an object");
    return body as Record<string, unknown>;
  } catch (error) {
    if (error instanceof DispatchError) throw error;
    throw new DispatchError("Send JSON.", "invalid", 400);
  }
}

function text(body: Record<string, unknown>, key: string, max: number): string {
  const value = body[key];
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function jobInput(body: Record<string, unknown>, testRun = ""): OperatorJobInput {
  const year = Number(text(body, "vehicleYear", 4));
  const vin = text(body, "vin", 17).toUpperCase();
  const pickupDate = text(body, "pickupDate", 10);
  const windowStart = text(body, "windowStart", 5);
  const windowEnd = text(body, "windowEnd", 5);
  const equipment = text(body, "equipment", 20).toLowerCase();
  if (!Number.isInteger(year) || year < 1950 || year > new Date().getFullYear() + 1) {
    throw new DispatchError("Choose the vehicle year.", "invalid", 422);
  }
  if (text(body, "vehicleMake", 40).length < 1 || text(body, "vehicleModel", 60).length < 1) {
    throw new DispatchError("Enter the make and model.", "invalid", 422);
  }
  if (vin && !VIN.test(vin)) throw new DispatchError("A VIN is 17 letters and numbers, with no I, O, or Q.", "invalid", 422);
  if (!ZIP.test(text(body, "pickupZip", 5)) || !ZIP.test(text(body, "deliveryZip", 5))) {
    throw new DispatchError("Enter both ZIP codes.", "invalid", 422);
  }
  if (!DATE_PATTERN.test(pickupDate)) throw new DispatchError("Choose a pickup date.", "invalid", 422);
  if ((windowStart && !TIME_PATTERN.test(windowStart)) || (windowEnd && !TIME_PATTERN.test(windowEnd))) {
    throw new DispatchError("Use a 24-hour window, like 14:30.", "invalid", 422);
  }
  const pay = Number(body.payCents);
  return {
    vehicleYear: year,
    vehicleMake: text(body, "vehicleMake", 40),
    vehicleModel: text(body, "vehicleModel", 60),
    vin,
    pickupZip: text(body, "pickupZip", 5),
    deliveryZip: text(body, "deliveryZip", 5),
    pickupStreet: text(body, "pickupStreet", 120),
    deliveryStreet: text(body, "deliveryStreet", 120),
    pickupDate,
    deliveryDate: DATE_PATTERN.test(text(body, "deliveryDate", 10)) ? text(body, "deliveryDate", 10) : pickupDate,
    windowStart,
    windowEnd,
    equipment: equipment === "enclosed" || equipment === "either" ? equipment : "open",
    payCents: Number.isInteger(pay) && pay >= 0 && pay <= 2_000_000_00 ? pay : 0,
    contactName: text(body, "contactName", 80),
    contactPhone: digitsOnly(text(body, "contactPhone", 20)).slice(0, 15),
    contactEmail: text(body, "contactEmail", 120).toLowerCase(),
    notes: text(body, "notes", 500),
    testRun,
  };
}

export function capacityValue(body: Record<string, unknown>): number {
  const value = Number(body.dailyCapacity);
  if (!Number.isInteger(value) || value < MIN_DAILY_CAPACITY || value > MAX_DAILY_CAPACITY) {
    throw new DispatchError(`Daily capacity must be ${MIN_DAILY_CAPACITY}–${MAX_DAILY_CAPACITY}.`, "invalid", 422);
  }
  return value;
}
