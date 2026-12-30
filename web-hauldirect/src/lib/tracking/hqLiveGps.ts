/** HQ read-only projection of Driver app GPS. Never infer motion from shipment progress. */
export interface HqGpsFix {
  lat: number;
  lng: number;
  timestampMs: number;
  speedMph?: number;
  headingDegrees?: number;
  routePhase?: string;
  shipmentId?: string;
}

export const GPS_STALE_MS = 2 * 60_000;
const MAX_CLOCK_SKEW_MS = 60_000;
export const MOVING_THRESHOLD_MPH = 2;

type Dict = Record<string, unknown>;
function dict(value: unknown): Dict {
  return value !== null && typeof value === "object" ? value as Dict : {};
}
function number(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function gpsTimestampMs(value: unknown): number | undefined {
  const direct = number(value);
  if (direct !== undefined) return direct > 0 ? (direct < 10_000_000_000 ? direct * 1000 : direct) : undefined;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }
  const timestamp = dict(value);
  const seconds = number(timestamp.seconds) ?? number(timestamp._seconds);
  const nanos = number(timestamp.nanoseconds) ?? number(timestamp._nanoseconds) ?? 0;
  return seconds !== undefined && seconds > 0 ? seconds * 1000 + nanos / 1_000_000 : undefined;
}

export function readDriverGps(raw: Dict): HqGpsFix | undefined {
  const gps = dict(raw.gps);
  const lat = number(gps.lat);
  const lng = number(gps.lng);
  // Prefer the device capture timestamp to a later Firestore sync timestamp.
  const timestampMs = gpsTimestampMs(raw.gps_deviceTimestamp) ?? gpsTimestampMs(raw.gps_updatedAt);
  if (lat === undefined || lng === undefined || Math.abs(lat) > 90 || Math.abs(lng) > 180 ||
      (lat === 0 && lng === 0) || timestampMs === undefined) return undefined;
  const mps = number(raw.gps_speedMps);
  const mph = number(raw.gps_speedMph);
  const heading = number(raw.gps_heading);
  return {
    lat, lng, timestampMs,
    speedMph: mps !== undefined && mps >= 0 ? mps * 2.2369362921 : mph !== undefined && mph >= 0 ? mph : undefined,
    headingDegrees: heading !== undefined && heading >= 0 && heading < 360 ? heading : undefined,
    routePhase: text(raw.gps_routePhase),
    shipmentId: text(raw.gps_shipmentId),
  };
}

export type GpsMotion = "moving" | "stopped" | "unknown" | "stale";
export const GPS_MOTION_META = {
  moving: { label: "Moving", color: "hsl(145 70% 50%)" },
  stopped: { label: "Stopped", color: "hsl(38 95% 58%)" },
  unknown: { label: "Speed unavailable", color: "hsl(210 12% 62%)" },
  stale: { label: "GPS stale", color: "hsl(210 12% 62%)" },
} as const;

export function gpsMotion(fix: HqGpsFix | undefined, now = Date.now()): GpsMotion | undefined {
  if (!fix || fix.timestampMs > now + MAX_CLOCK_SKEW_MS) return undefined;
  if (now - fix.timestampMs >= GPS_STALE_MS) return "stale";
  if (fix.speedMph === undefined) return "unknown";
  return fix.speedMph >= MOVING_THRESHOLD_MPH ? "moving" : "stopped";
}

