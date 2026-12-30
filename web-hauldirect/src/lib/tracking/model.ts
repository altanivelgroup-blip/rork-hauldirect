import type { HqGpsFix } from "./hqLiveGps";
import { gpsMotion } from "./hqLiveGps";
import type { PlannedStop } from "./stadiaLiveRoad";
export type Source = "fleet" | "request";
export type TrackingRow = {
  source: Source; id: string; key: string; reference: string; vehicle: string; status: string;
  driver: string; assignmentId?:string; leaseExpiresAt?:number; pickup: PlannedStop; delivery: PlannedStop;
  canShare: boolean; canMessage: boolean; fix?: HqGpsFix; sharing: boolean;
};
export type TrackingSnapshot = { version?:1; driverId?:string; role: "owner" | "driver"; rows: TrackingRow[] };
export const GPS_LEASE_MS=120_000;
export function leaseExpiresAt(value:unknown,updatedAt:unknown):number {
  if(typeof value==="number"&&Number.isFinite(value)&&value>0)return value;
  return typeof updatedAt==="number"&&Number.isFinite(updatedAt)&&updatedAt>0?updatedAt+GPS_LEASE_MS:0;
}
export const tripKey = (source: Source,id: string) => source + ":" + id;
export function transportMoving(row: Pick<TrackingRow,"source"|"status">) {
  return row.source === "fleet" ? row.status === "in_transit" : ["picked_up","in_transit"].includes(row.status);
}
export function statusOf(row: TrackingRow, now = Date.now()) {
  if (!row.sharing) return "off";
  if (row.leaseExpiresAt!==undefined && row.leaseExpiresAt<=now) return "stale";
  return gpsMotion(row.fix,now) ?? "waiting";
}
export function captureFix(input: Record<string, unknown>, now = Date.now()): HqGpsFix | undefined {
  const lat = input.lat, lng = input.lng, timestampMs = input.timestampMs;
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)
    || Math.abs(lat)>90 || Math.abs(lng)>180 || (lat===0&&lng===0)
    || typeof timestampMs !== "number" || !Number.isFinite(timestampMs) || timestampMs < now-120000 || timestampMs > now+60000) return undefined;
  const speed = input.speedMph, heading = input.headingDegrees;
  return {lat,lng,timestampMs,
    ...(typeof speed==="number"&&Number.isFinite(speed)&&speed>=0&&speed<=200?{speedMph:speed}:{}),
    ...(typeof heading==="number"&&Number.isFinite(heading)&&heading>=0&&heading<360?{headingDegrees:heading}:{})};
}
