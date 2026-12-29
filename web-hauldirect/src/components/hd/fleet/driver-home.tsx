import { CalendarDays, CheckCircle2, MapPin, MessageSquare, Navigation, Truck } from "lucide-react";
import { Badge, Card, GoldButton } from "@/components/hd/brand";
import { EvidenceActions } from "@/components/hd/fleet/evidence";
import type { OpenEvidence } from "@/components/hd/fleet/evidence";
import type { WorkspaceView } from "@/components/hd/fleet/workspace";
import type { Act } from "@/components/hd/fleet/forms";
import type { FleetSnapshot } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";
import { translate } from "@/lib/fleet-i18n";
import { missingEvidenceForAdvance, requiredEvidenceForAdvance } from "@/lib/evidence";
import { vehicleLabel, workspaceLabel } from "@/lib/transport-workspace";

export function DriverHome({ data, lang, onView, onEvidence, onAdvance, busyId }: {
  data: FleetSnapshot; lang: Lang; onView: (view: WorkspaceView) => void; onEvidence: OpenEvidence; onAdvance: Act; busyId: string;
}) {
  const w = (en: string, es: string) => workspaceLabel(lang,en,es);
  const mine = data.loads.filter(load => load.driverId === data.me.driverId);
  const priority = {in_transit:0,en_route:1,booked:2,delivered:3};
  const active = mine.filter(l=>l.status!=="delivered").sort((a,b)=>priority[a.status]-priority[b.status] || a.pickupDate.localeCompare(b.pickupDate));
  return <section className="mt-5 space-y-4">
    <div><p className="text-sm font-semibold text-hd-gold-hi">{data.me.name}</p><h1 className="mt-1 text-3xl font-black tracking-tight">{w("My assigned transports", "Mis transportes asignados")}</h1></div>
    <div className="grid grid-cols-2 gap-3">
      <Card className="p-3"><p className="text-xs text-[#C7CCD3]">{w("Active", "Activos")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-hd-gold-hi">{active.length}</p></Card>
      <Card className="p-3"><p className="text-xs text-[#C7CCD3]">{w("Delivered", "Entregados")}</p><p className="mt-1 text-2xl font-bold tabular-nums text-emerald-300">{mine.length-active.length}</p></Card>
    </div>
    <div className="grid grid-cols-2 gap-2">
      <button type="button" onClick={()=>onView("road")} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-hd-gold/40 font-semibold text-hd-gold-hi"><Navigation className="size-5"/>{w("Road command", "Control de ruta")}</button>
      <button type="button" onClick={()=>onView("messages")} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-hd-gold/40 font-semibold text-hd-gold-hi"><MessageSquare className="size-5"/>{w("Messages", "Mensajes")}</button>
    </div>
    {active.length ? <div className="grid gap-3 lg:grid-cols-2">{active.map(load=>{
      const delivery = load.status === "in_transit";
      const missing = missingEvidenceForAdvance(load);
      const phase = requiredEvidenceForAdvance(load.status);
      const address = delivery ? [load.destBusiness,load.destStreet,load.destCity,load.destState,load.destZip] : [load.originBusiness,load.originStreet,load.originCity,load.originState,load.originZip];
      return <Card key={load.id} className="space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-mono text-xs text-hd-gold-hi">{load.reference}</p><h2 className="mt-1 text-lg font-bold">{vehicleLabel(load)}</h2></div><Badge tone="gold">{translate(lang,load.status)}</Badge></div>
        <p className="text-sm text-[#C7CCD3]">{load.originCity}, {load.originState} → {load.destCity}, {load.destState}</p>
        <div className="rounded-xl bg-[#0F1A2B] p-3"><h3 className="flex items-center gap-2 text-sm font-bold text-hd-gold-hi"><MapPin className="size-4"/>{delivery?w("Next: delivery", "Siguiente: entrega"):w("Next: pickup", "Siguiente: recogida")}</h3><p className="mt-1 break-words text-sm">{address.filter(Boolean).join(", ")}</p><p className="mt-2 flex items-center gap-2 text-xs text-[#C7CCD3]"><CalendarDays className="size-4"/>{delivery?[load.deliveryDate,load.deliveryStart].filter(Boolean).join(" · "):[load.pickupDate,load.pickupStart].filter(Boolean).join(" · ")}</p></div>
        <EvidenceActions load={load} lang={lang} onOpen={onEvidence}/>
        {phase&&!missing&&<p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300"><CheckCircle2 className="size-4"/>{w("Required evidence sealed", "Evidencia requerida sellada")}</p>}
        <GoldButton type="button" loading={busyId === load.id} onClick={()=>missing?onEvidence(load.id,missing):void onAdvance({action:"advance",id:load.id,from:load.status})} className="h-12 rounded-xl text-sm">{missing === "pickup" ? w("Complete pickup evidence", "Completar evidencia de recogida") : missing === "delivery" ? w("Complete delivery evidence", "Completar evidencia de entrega") : translate(lang,load.status === "booked" ? "next_booked" : load.status === "en_route" ? "next_en_route" : "next_in_transit")}</GoldButton>
      </Card>;
    })}</div>:<Card className="py-10 text-center"><Truck className="mx-auto size-10 text-hd-gold-hi"/><h2 className="mt-3 font-semibold">{w("No active assignments", "No hay asignaciones activas")}</h2><p className="mt-1 text-sm text-[#C7CCD3]">{w("Dispatch assignments will appear here.", "Las asignaciones de despacho aparecerán aquí.")}</p></Card>}
    <button type="button" onClick={()=>onView("transports")} className="min-h-12 w-full rounded-xl border border-hd-gold/30 text-sm font-semibold text-hd-gold-hi">{w("View all my transports", "Ver todos mis transportes")}</button>
  </section>;
}
