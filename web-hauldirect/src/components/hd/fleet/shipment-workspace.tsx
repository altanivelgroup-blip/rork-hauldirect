import { ArrowLeft, ArrowRight, CarFront, Package } from "lucide-react";
import { useCallback, useState } from "react";
import type { ReactNode } from "react";
import { Card, GoldButton, Wordmark } from "@/components/hd/brand";
import { LoadForm, translator } from "@/components/hd/fleet/forms";
import type { Act } from "@/components/hd/fleet/forms";
import type { FleetSnapshot, FleetUnit } from "@/lib/fleet";
import type { Lead } from "@/lib/billing";
import type { Lang } from "@/lib/fleet-i18n";
import type { TransportDraft } from "@/lib/transport-workspace";
import { kindOf, w } from "@/lib/shipment-creation";
import type { ShipmentKind } from "@/lib/shipment-creation";

export function ShipmentTypePicker({ lang, onChoose }: { lang: Lang; onChoose: (kind: ShipmentKind) => void }) {
  const label = (en: string, es: string) => w(lang, en, es);
  return <section aria-label={label("Shipment type", "Tipo de envío")} className="pt-8 sm:pt-10">
    <h1 className="text-3xl font-black sm:text-4xl">{label("What are you hauling?", "¿Qué vas a transportar?")}</h1>
    <p className="mt-2 text-sm text-[#C7CCD3]">{label("Choose a shipment type to open the dedicated creation workspace.", "Elige el tipo de envío para abrir su formulario de creación.")}</p>
    <div className="mt-6 grid gap-4 md:grid-cols-2">
      {([
        { kind:"auto", Icon:CarFront, title:label("Auto Shipment", "Envío de vehículos"), description:label("Cars, SUVs, pickups and vehicle transportation.", "Autos, SUV, camionetas y transporte de vehículos."), features:[label("VIN scanner and vehicle details","Escáner VIN y datos del vehículo"), label("Pickup and delivery evidence","Evidencia de recogida y entrega"), label("Carrier equipment and mileage","Equipo del transportista y millas")], button:label("Start Auto Shipment","Crear envío de vehículos") },
        { kind:"freight", Icon:Package, title:label("Freight Shipment", "Envío de carga"), description:label("Commodities, pallets, machinery and commercial cargo.", "Mercancías, tarimas, maquinaria y carga comercial."), features:[label("Cargo description, weight and dimensions","Descripción, peso y dimensiones"), label("Pickup and delivery scheduling","Programación de recogida y entrega"), label("Equipment and driver assignment","Asignación de equipo y conductor")], button:label("Start Freight Shipment","Crear envío de carga") },
      ] as const).map(({ kind, Icon, title, description, features, button }) => <Card key={kind} className="flex min-h-[320px] flex-col rounded-xl p-6 sm:p-8">
        <div className="grid size-14 place-items-center rounded-xl bg-hd-gold/15 text-hd-gold-hi"><Icon className="size-8"/></div>
        <h2 className="mt-5 text-2xl font-bold">{title}</h2><p className="mt-2 text-sm text-[#C7CCD3]">{description}</p>
        <ul className="my-5 space-y-3 text-sm">{features.map(feature => <li key={feature} className="flex items-center gap-3"><span className="size-2 shrink-0 rounded-full bg-hd-gold-hi"/>{feature}</li>)}</ul>
        <GoldButton type="button" className="mt-auto h-12 rounded-lg text-base" onClick={() => onChoose(kind)}>{button}<ArrowRight className="size-4"/></GoldButton>
      </Card>)}
    </div>
  </section>;
}

export function ShipmentWorkspace({ snapshot, trucks, single, act, lang, lead, draft, onDraft, draftStored, onClose, onDone, error, topActions, review = false }: {
  review?: boolean;
  snapshot: FleetSnapshot; trucks: FleetUnit[]; single: boolean; act: Act; lang: Lang; lead?: Lead;
  draft?: TransportDraft | null; onDraft?: (draft: TransportDraft) => void; draftStored?: boolean;
  onClose: () => void; onDone: () => void; error?: string; topActions?: ReactNode;
}) {
  const [localDraft, setLocalDraft] = useState<TransportDraft | null>(draft ?? null);
  const [kind, setKind] = useState<ShipmentKind | null>(() => kindOf(draft?.values.shipmentKind));
  const save = useCallback((next: TransportDraft) => {
    setLocalDraft(next);
    onDraft?.(next);
  }, [onDraft]);
  const label = (en: string, es: string) => w(lang, en, es);
  const close = () => {
    if (lead && localDraft && !window.confirm(label("Leave this request without creating a shipment?", "¿Salir de esta solicitud sin crear un envío?"))) return;
    onClose();
  };
  return <div className="min-h-dvh">
    <header className="sticky top-0 z-20 border-b border-hd-gold/20 bg-[#0F1A2B]">
      <div className="mx-auto flex max-w-[1800px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={close} className="inline-flex items-center gap-2 rounded-lg border border-hd-gold/30 px-3 py-2 text-sm font-semibold"><ArrowLeft className="size-4"/>{label("Back to dashboard", "Volver al panel")}</button>
          <Wordmark size="sm"/>
        </div>
        <div className="flex items-center gap-2">{topActions}</div>
      </div>
    </header>
    <main className="mx-auto max-w-[1800px] px-4 py-4 sm:px-6">
      {review && <div role="status" className="mb-4 rounded-lg border border-hd-gold/30 bg-hd-gold/10 p-3 text-sm font-semibold text-hd-gold-hi">{label("BUILDER PREVIEW · Test shipment only; no live dispatch or Firebase writes.", "VISTA DE CONSTRUCCIÓN · Envío de prueba; sin despacho real.")}</div>}
      {error && <p role="alert" className="mb-4 rounded-lg border border-red-400/50 bg-red-400/10 p-3 text-sm">{error}</p>}
      {!kind ? <ShipmentTypePicker lang={lang} onChoose={setKind}/> : <>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div><h1 className="text-2xl font-black sm:text-3xl">{kind === "auto" ? label("Create Auto Shipment","Crear envío de vehículos") : label("Create Freight Shipment","Crear envío de carga")}</h1></div>
          <button type="button" className="inline-flex items-center gap-2 rounded-lg border border-hd-gold/30 px-3 py-2 text-sm" onClick={() => setKind(null)}><ArrowLeft className="size-4"/>{label("Shipment type","Tipo de envío")}</button>
        </div>
        <LoadForm key={kind} kind={kind} snapshot={snapshot} trucks={trucks} single={single} t={translator(lang)} act={act} lang={lang} lead={lead} draft={localDraft} onDraft={save} draftStored={lead ? false : draftStored} onDone={onDone}/>
      </>}
    </main>
  </div>;
}
