import { Camera, CheckCircle2, FileSignature, Lock } from "lucide-react";
import type { FleetLoad, Phase } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";
import { EVIDENCE_PHASES, deliveryEvidenceLocked, phaseComplete, signatureRecorded } from "@/lib/evidence";
import { workspaceLabel } from "@/lib/transport-workspace";
import { cn } from "@/lib/utils";

export type OpenEvidence = (id: string, phase?: Phase) => void;

export function evidenceTitle(phase: Phase, lang: Lang) {
  return phase === "pickup"
    ? workspaceLabel(lang, "Pickup evidence (BOL)", "Evidencia de recogida (BOL)")
    : workspaceLabel(lang, "Delivery evidence (POD)", "Evidencia de entrega (POD)");
}

export function EvidenceActions({ load, lang, onOpen, selectedPhase }: { load: FleetLoad; lang: Lang; onOpen: OpenEvidence; selectedPhase?: Phase }) {
  const w = (en: string, es: string) => workspaceLabel(lang, en, es);
  return <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label={w("Shipment evidence", "Evidencia del envío")}>
    {EVIDENCE_PHASES.map(phase => {
      const signoff = load[phase];
      const locked = phase === "delivery" && deliveryEvidenceLocked(load.status);
      const complete = phaseComplete(signoff);
      const signed = signatureRecorded(signoff);
      const selected = selectedPhase === phase;
      const Icon = complete ? CheckCircle2 : locked ? Lock : FileSignature;
      return <button key={phase} type="button" aria-pressed={selectedPhase ? selected : undefined}
        onClick={() => onOpen(load.id, phase)}
        className={cn("min-w-0 rounded-xl border p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-hd-gold", selected ? "border-hd-gold bg-hd-gold/15" : complete ? "border-emerald-400/40 bg-emerald-500/5 hover:bg-emerald-500/10" : "border-hd-gold/30 bg-[#141A24] hover:border-hd-gold")}>
        <span className={cn("flex items-center gap-1.5 text-xs font-bold", complete ? "text-emerald-300" : "text-hd-gold-hi")}><Icon className="size-4 shrink-0" />{evidenceTitle(phase, lang)}</span>
        <span className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-[#C7CCD3]"><Camera className="size-3 shrink-0" />{signoff.photos.length} {w(signoff.photos.length === 1 ? "photo" : "photos", signoff.photos.length === 1 ? "foto" : "fotos")} · {signed ? w("Signed", "Firmada") : w("Signature pending", "Firma pendiente")}</span>
        {locked && <span className="mt-1 block text-[10px] text-[#C7CCD3]/80">{w("Opens after pickup", "Disponible tras recogida")}</span>}
      </button>;
    })}
  </div>;
}
