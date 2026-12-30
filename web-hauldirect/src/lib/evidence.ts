import type { FleetLoad, LoadStatus, Phase, Signoff } from "@/lib/fleet";

export const MAX_PHASE_PHOTOS = 12;
export const EVIDENCE_PHASES = ["pickup", "delivery"] as const;

export function signatureRecorded(signoff: Signoff) {
  return Boolean(signoff.signedAt && signoff.signatureKey && signoff.signerName?.trim());
}

export function phaseComplete(signoff: Signoff) {
  return signoff.photos.length > 0 && signatureRecorded(signoff);
}

export function deliveryEvidenceLocked(status: LoadStatus) {
  return status !== "in_transit" && status !== "delivered";
}

// Preserve signed evidence. Older records signed without any photo can append
// one dated supplemental image, without changing the original signature.
export function photoEvidenceConfirmed(signoff: Signoff) {
  return Boolean(signoff.photoConfirmedAt && signoff.photoConfirmedBy);
}

// Match the exact photo set seen by the carrier, not just a photo count.
export function evidenceConfirmationIssue(signoff: Signoff, ids: unknown): "locked" | "evidence_required" | "stale" | null {
  if (!signoff.photos.length) return "evidence_required";
  if (signoff.signedAt) return "locked";
  if (!Array.isArray(ids) || ids.length !== signoff.photos.length ||
      ids.some((id, i) => typeof id !== "string" || id !== signoff.photos[i].id)) return "stale";
  return null;
}

export function canAddEvidencePhoto(signoff: Signoff) {
  return !photoEvidenceConfirmed(signoff) && signoff.photos.length < MAX_PHASE_PHOTOS && (!signoff.signedAt || (signatureRecorded(signoff) && signoff.photos.length === 0));
}

export function requiredEvidenceForAdvance(status: LoadStatus): Phase | null {
  if (status === "en_route") return "pickup";
  if (status === "in_transit") return "delivery";
  return null;
}

export function defaultEvidencePhase(status: LoadStatus): Phase {
  return deliveryEvidenceLocked(status) ? "pickup" : "delivery";
}

export function missingEvidenceForAdvance(load: Pick<FleetLoad, "status" | "pickup" | "delivery">): Phase | null {
  const phase = requiredEvidenceForAdvance(load.status);
  return phase && !phaseComplete(load[phase]) ? phase : null;
}
