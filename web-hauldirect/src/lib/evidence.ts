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
export function canAddEvidencePhoto(signoff: Signoff) {
  return signoff.photos.length < MAX_PHASE_PHOTOS && (!signoff.signedAt || (signatureRecorded(signoff) && signoff.photos.length === 0));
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

export type EvidenceKind = "photo" | "signature";
export type EvidenceInput = { id: string; phase: Phase; kind: EvidenceKind; signerName: string; file: File };
export const MAX_EVIDENCE_BYTES = 4_500_000;

export function evidenceInputIssue(input: EvidenceInput) {
  if (!EVIDENCE_PHASES.includes(input.phase) || !["photo", "signature"].includes(input.kind)) return { message: "Choose a valid evidence phase and type.", code: "invalid", status: 422 };
  if (input.file.size > MAX_EVIDENCE_BYTES) return { message: "That image is too large.", code: "too_large", status: 413 };
  if (!input.file.size || input.file.type !== (input.kind === "signature" ? "image/png" : "image/jpeg")) return { message: "Unsupported or empty image.", code: "invalid", status: 422 };
  if (input.kind === "signature" && input.signerName.trim().length < 2) return { message: "Enter the signer's name.", code: "invalid", status: 422 };
  return null;
}

// Basic format sanity check in addition to MIME. This is not an image decoder or proof of authenticity.
export function evidenceImageMatches(bytes: ArrayBuffer, kind: EvidenceKind) {
  const b = new Uint8Array(bytes);
  if (kind === "photo") return b.length >= 5 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff && b[b.length-2] === 0xff && b[b.length-1] === 0xd9;
  const png = [137,80,78,71,13,10,26,10];
  return b.length >= 45 && png.every((n,i) => b[i] === n) && b[12] === 73 && b[13] === 72 && b[14] === 68 && b[15] === 82 && b[b.length-8] === 73 && b[b.length-7] === 69 && b[b.length-6] === 78 && b[b.length-5] === 68;
}

export function evidenceWriteIssue(load: Pick<FleetLoad, "status" | "pickup" | "delivery">, phase: Phase, kind: EvidenceKind) {
  const signoff = load[phase];
  if (signoff.signedAt && !(kind === "photo" && canAddEvidencePhoto(signoff))) return { message: "That sign-off is already signed.", code: "locked", status: 409 };
  if (phase === "delivery" && deliveryEvidenceLocked(load.status)) return { message: "Delivery sign-off opens once the load is in transit.", code: "invalid", status: 422 };
  if (kind === "photo" && signoff.photos.length >= MAX_PHASE_PHOTOS) return { message: "12 photos is the limit.", code: "invalid", status: 422 };
  if (kind === "signature" && !signoff.photos.length) return { message: "Save at least one photo before signing.", code: "evidence_required", status: 422 };
  return null;
}
