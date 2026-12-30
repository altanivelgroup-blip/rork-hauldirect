import type { Phase, Signoff } from "@/lib/fleet";

export const QUICK_EVIDENCE_KIND = "quick_evidence";
export const QUICK_EVIDENCE_COLLECTION = "vehicleEvidence";
export type QuickEvidenceRecord = {
  id: string; reference: string; cargoKind: "auto" | "freight"; description: string;
  customer: string; vin: string; pickupLocation: string; deliveryLocation: string;
  driverId: string; createdAt: string;
  status: "en_route" | "in_transit" | "delivered";
  pickup: Signoff; delivery: Signoff;
  pickupConfirmedAt: string; deliveryConfirmedAt: string;
};
export type QuickEvidenceSnapshot = { records: QuickEvidenceRecord[] };
export type QuickEvidenceActor = { role: "owner" } | { role: "driver"; driver: { id: string } };
export function canAccessQuickEvidence(kind: string, driverId: string, actor: QuickEvidenceActor): boolean {
  return kind === QUICK_EVIDENCE_KIND && (actor.role === "owner" || actor.driver.id === driverId);
}
export function completeEvidencePhase(signoff: Signoff): boolean {
  return signoff.photos.length > 0 && Boolean(signoff.signerName && signoff.signedAt && signoff.signatureKey);
}
export function evidenceStatus(all: Record<Phase, Signoff>): QuickEvidenceRecord["status"] {
  return !completeEvidencePhase(all.pickup) ? "en_route" : completeEvidencePhase(all.delivery) ? "delivered" : "in_transit";
}
export function evidenceWriteError(all: Record<Phase, Signoff>, phase: Phase, kind: "photo" | "signature"): string | null {
  if (phase === "delivery" && !completeEvidencePhase(all.pickup)) return "Complete pickup evidence first.";
  if (all[phase].signedAt) return "This evidence phase is sealed.";
  if (kind === "photo" && all[phase].photos.length >= 12) return "12 photos is the limit.";
  if (kind === "signature" && !all[phase].photos.length) return "Save at least one photo before signing.";
  return null;
}

export function quickEvidenceDescription(kind:"auto"|"freight", description:string):string {
  return description.trim().slice(0,200) || (kind==="auto"?"Auto evidence":"Freight evidence");
}

export function evidenceConfirmationError(all:Record<Phase,Signoff>,phase:Phase):string|null {
  if (phase==="delivery"&&!completeEvidencePhase(all.pickup)) return "Complete pickup evidence first.";
  if (all[phase].signedAt) return "This evidence phase is sealed.";
  if (!all[phase].photos.length) return "Save at least one photo before confirming evidence.";
  return null;
}
export function confirmedEvidenceWriteError(all:Record<Phase,Signoff>,phase:Phase,kind:"photo"|"signature",confirmedAt:string):string|null {
  const guard=evidenceWriteError(all,phase,kind);
  if(guard)return guard;
  if(kind==="signature"&&!confirmedAt)return "Review and confirm the photo evidence before signing.";
  if(kind==="photo"&&confirmedAt)return "Photo evidence is confirmed; no further photos can be added.";
  return null;
}
