import type { FleetLoad, Phase, Signoff } from "./fleet";

export const MAX_FLEET_PDF_BYTES = 3_800_000;
export function signedEvidenceReady(s: Signoff, loadId: string, phase: Phase): boolean {
  const prefix = "fleet/" + loadId + "/" + phase + "/";
  const validKey = (key: string, ext: string) => typeof key === "string" && key.startsWith(prefix) &&
    /^[a-zA-Z0-9_-]+$/.test(key.slice(prefix.length, -ext.length)) && key.endsWith(ext);
  return Boolean(s && typeof s.signerName === "string" && s.signerName.trim() &&
    Number.isFinite(Date.parse(s.signedAt)) && validKey(s.signatureKey, ".png") &&
    Array.isArray(s.photos) && s.photos.length > 0 && s.photos.length <= 12 &&
    new Set(s.photos.map(p => p?.id)).size === s.photos.length &&
    s.photos.every(p => p && typeof p.id === "string" && p.key === prefix + p.id + ".jpg" &&
      validKey(p.key, ".jpg") && Number.isFinite(Date.parse(p.at))));
}
export function fleetDocumentReady(load: Pick<FleetLoad,"id"|"status"|"pickup"|"delivery">, phase: Phase): boolean {
  const pickup = signedEvidenceReady(load.pickup, load.id, "pickup");
  return phase === "pickup" ? pickup && (load.status === "in_transit" || load.status === "delivered") :
    phase === "delivery" && pickup && load.status === "delivered" && signedEvidenceReady(load.delivery, load.id, "delivery");
}
