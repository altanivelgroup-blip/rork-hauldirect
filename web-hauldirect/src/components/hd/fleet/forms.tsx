import type { User } from "firebase/auth";
import * as Dialog from "@radix-ui/react-dialog";
import { Camera, Check, Eye, Loader2, MapPin, ScanLine, Truck, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { Card, GoldButton } from "@/components/hd/brand";
import { Field, SelectInput, TextInput } from "@/components/hd/fields";
import { ContactFields, contactValues } from "@/components/hd/fleet/billing";
import { operatorFetch } from "@/components/hd/operator-shell";
import type { Lead } from "@/lib/billing";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EQUIPMENT, OWNER_DRIVER, money, ratePerMileCents } from "@/lib/fleet";
import type { FleetLoad, FleetSnapshot, FleetUnit, Phase } from "@/lib/fleet";
import { translate } from "@/lib/fleet-i18n";
import type { Lang, StringKey } from "@/lib/fleet-i18n";
import { isoDate } from "@/lib/transport-request";
import { VinScan } from "@/components/hd/vin-scan";
import type { TransportDraft } from "@/lib/transport-workspace";
import { workspaceLabel } from "@/lib/transport-workspace";
import { canAddEvidencePhoto, deliveryEvidenceLocked, MAX_PHASE_PHOTOS, phaseComplete, signatureRecorded, photoEvidenceConfirmed } from "@/lib/evidence";
import { evidenceTitle } from "@/components/hd/fleet/evidence";
import { FREIGHT_CATEGORIES, FREIGHT_NUMBERS, loadAssignment, readiness, shipmentNumbers, shipmentPayload, VIN_PATTERN } from "@/lib/shipment-creation";
import type { ShipmentKind, ShipmentValues } from "@/lib/shipment-creation";

export type T = (key: StringKey) => string;
export const translator = (lang: Lang): T => (key) => translate(lang, key);
export type Act = (body: Record<string, unknown>) => Promise<boolean>;

export function Drawer({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="right"
        aria-describedby={undefined}
        className="w-full overflow-y-auto border-l border-hd-gold/30 bg-[#0F1A2B] p-5 text-[#F4F1EA] sm:max-w-lg"
      >
        <SheetHeader>
          <SheetTitle className="text-left text-[22px] font-bold text-[#F4F1EA]">{title}</SheetTitle>
        </SheetHeader>
        <div className="mt-4">{children}</div>
      </SheetContent>
    </Sheet>
  );
}

export function driverName(snapshot: FleetSnapshot, id: string, t: T): string {
  if (id === OWNER_DRIVER) return t("meOwner");
  return snapshot.drivers.find((d) => d.id === id)?.name ?? "—";
}

export function DriverOptions({ snapshot, t }: { snapshot: FleetSnapshot; t: T }) {
  return (
    <>
      <option value={OWNER_DRIVER}>{t("meOwner")}</option>
      {snapshot.drivers.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </>
  );
}

function ShipmentSection({ title, children }: { title: string; children: ReactNode }) {
  return <Card className="space-y-4 rounded-xl p-4 sm:p-5"><h2 className="text-lg font-bold">{title}</h2>{children}</Card>;
}

export function LoadForm({
  snapshot, trucks, single, t, act, onDone, lead, lang = "en", draft, onDraft, draftStored = true, kind = "auto", onSaveDraft, serverError,
}: {
  snapshot: FleetSnapshot; trucks: FleetUnit[]; single: boolean; t: T; act: Act; onDone: () => void;
  lead?: Lead; lang?: Lang; draft?: TransportDraft | null; onDraft?: (draft: TransportDraft) => void;
  draftStored?: boolean; kind?: ShipmentKind; onSaveDraft?: () => void; serverError?: string;
}) {
  const today = isoDate(new Date());
  const w = (en: string, es: string) => workspaceLabel(lang, en, es);
  const [v, setV] = useState<ShipmentValues>(() => ({
    pickupDate: today, deliveryDate: today, equipment: kind === "freight" ? "hotshot" : "wedge3",
    freightCategory: "general", commodity: lead?.cargo ?? "", ...draft?.values, shipmentKind: kind,
  }));
  const [contact, setContact] = useState(() => draft?.contact ?? contactValues(lead && {
    name: lead.contactName, email: lead.email, phone: lead.phone, lang: lead.lang, autoSend: false,
  }));
  const [scanning, setScanning] = useState(false);
  const [showTruckSetup, setShowTruckSetup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [decoded, setDecoded] = useState("");
  const [preview, setPreview] = useState(false);
  const [saved, setSaved] = useState(false);
  const draftMarker = useRef(JSON.stringify([v, contact]));
  const [hasDraft, setHasDraft] = useState(Boolean(draft));
  const currentDraft = (): TransportDraft => ({ values: v, contact, updatedAt: new Date().toISOString() });
  useEffect(() => {
    const marker = JSON.stringify([v, contact]);
    if (!onDraft || marker === draftMarker.current) return;
    draftMarker.current = marker;
    setHasDraft(true);
    setSaved(false);
    onDraft({ values: v, contact, updatedAt: new Date().toISOString() });
  }, [v, contact, onDraft]);
  const set = (key: string, value: string) => setV(old => ({ ...old, [key]: value }));
  const amounts = shipmentNumbers(v);
  const { rateCents, loadedMiles, deadheadMiles } = amounts;
  const rpm = Number.isFinite(loadedMiles + deadheadMiles + rateCents) ? ratePerMileCents(amounts) : 0;
  const vin = (v.vin ?? "").toUpperCase();
  const assignment = loadAssignment(v, trucks, snapshot, single);
  const checks = readiness(v, kind, lang, assignment);
  const missing = checks.filter(row => !row.ok);
  const ready = !missing.length;

  useEffect(() => {
    if (kind !== "auto" || !VIN_PATTERN.test(vin)) return;
    let live = true;
    void fetch(`/api/vin/${vin}`)
      .then(async res => res.ok ? await res.json() as { year: string; make: string; model: string; trim?: string | null } : null)
      .then(result => {
        if (!live || !result) return;
        setV(old => ({ ...old, year: result.year, make: result.make, model: result.model, vehicleTrim: old.vehicleTrim || result.trim || "" }));
        setDecoded(vin);
      }).catch((e: unknown) => console.warn("vin lookup failed", e));
    return () => { live = false; };
  }, [vin, kind]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) { setError(t("required")); return; }
    setBusy(true);
    setError("");
    try {
      const ok = await act({ ...shipmentPayload(v, kind), ...contact, leadId: lead?.id ?? "", action: "createLoad",
        vin: kind === "auto" ? vin : "", ...amounts, truckId: assignment.truckId, driverId: assignment.driverId });
      if (ok) onDone();
    } finally { setBusy(false); }
  }
  const input = (key: string, label: string, extra: Partial<React.ComponentProps<typeof TextInput>> = {}) => (
    <Field id={key} label={label}><TextInput id={key} className="h-11 min-w-0 rounded-lg px-3 text-base" value={v[key] ?? ""} onChange={e => set(key, e.target.value)} {...extra} /></Field>
  );
  const when = (prefix: "pickup" | "delivery") => (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
      <div className="col-span-2 sm:col-span-1">{input(`${prefix}Date`, t("date"), {type:"date"})}</div>
      {input(`${prefix}Start`, t("from"), {type:"time"})}{input(`${prefix}End`, t("to"), {type:"time"})}
    </div>
  );
  const place = (prefix: "origin" | "dest", label: string) => (
    <fieldset className="space-y-3 rounded-xl border border-hd-gold/20 p-3 sm:p-4">
      <legend className="px-1 font-bold text-hd-gold-hi">{label}</legend>
      {input(`${prefix}Business`, w("Business or dealership (optional)", "Empresa o concesionario (opcional)"), {maxLength:120})}
      {input(`${prefix}Street`, w("Street address", "Dirección"), {maxLength:160})}
      <div className="grid grid-cols-[minmax(0,1fr)_64px_82px] gap-2 sm:grid-cols-[minmax(0,2fr)_1fr_1fr]">
        {input(`${prefix}City`, t("city"))}{input(`${prefix}State`, t("state"), {maxLength:2, autoCapitalize:"characters"})}{input(`${prefix}Zip`, "ZIP", {maxLength:10,inputMode:"numeric"})}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">{input(`${prefix}ContactName`, w("Site contact (optional)", "Contacto en sitio (opcional)"), {maxLength:100})}{input(`${prefix}ContactPhone`, w("Site phone (optional)", "Teléfono (opcional)"), {maxLength:30,type:"tel"})}</div>
      {when(prefix === "origin" ? "pickup" : "delivery")}
    </fieldset>
  );

  return <>
    <Drawer open={showTruckSetup} title={t("addTruck")} onClose={() => setShowTruckSetup(false)}>
      <UnitForm snapshot={snapshot} kind="truck" fixedKind t={t} act={act} onDone={() => setShowTruckSetup(false)} />
    </Drawer>
    <form onSubmit={submit} noValidate className="pb-36 sm:pb-28" data-shipment-kind={kind}>
    {lead && <p className="mb-4 rounded-xl border border-hd-gold/40 bg-[#141A24] p-4">{t("directLead")}: {lead.pickup} → {lead.delivery}</p>}
    {hasDraft && onDraft && <p role="status" className="mb-3 text-xs text-[#C7CCD3]">{draftStored ? w("Draft saved in this browser tab.", "Borrador guardado en esta pestaña.") : w("Draft in memory only.", "Borrador solo en memoria.")}</p>}
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(265px,320px)] xl:gap-5">
      <div className="min-w-0 space-y-4">
        {kind === "auto" ? <ShipmentSection title={w("Vehicle information", "Información del vehículo")}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">{input("vin", "VIN", { maxLength:17, autoCapitalize:"characters" })}</div>
            <GoldButton type="button" className="h-11 w-full rounded-lg px-4 text-sm shadow-none sm:w-auto" onClick={() => setScanning(s => !s)}><ScanLine className="size-4"/>{scanning ? w("Close VIN scanner", "Cerrar escáner") : w("Scan VIN with camera", "Escanear VIN con cámara")}</GoldButton>
          </div>
          {scanning && <VinScan onUse={(nextVin, result) => { setV(old => ({ ...old, vin: nextVin, ...(result ?? {}) })); setScanning(false); }} />}
          <p className="text-sm text-[#C7CCD3]">{decoded === vin && vin ? <span className="font-semibold text-[#34C759]">NHTSA ✓ {w("Vehicle decoded", "Vehículo decodificado")}</span> : w("Enter a 17-character VIN to look up vehicle details.", "Ingrese un VIN de 17 caracteres para consultar el vehículo.")}</p>
          <div className="grid gap-3 sm:grid-cols-3">{input("year", t("year"), {inputMode:"numeric",maxLength:4})}{input("make", t("make"))}{input("model", t("model"))}</div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {input("vehicleTrim", w("Trim", "Versión"), {maxLength:60})}{input("vehicleColor", w("Color", "Color"), {maxLength:40})}
            {input("vehicleBody", w("Body style", "Carrocería"), {maxLength:60})}{input("vehicleDrive", w("Drive type", "Tracción"), {maxLength:40})}{input("odometer", w("Odometer (mi)", "Odómetro (mi)"), {inputMode:"numeric",maxLength:12})}
            <Field id="vehicleCondition" label={w("Condition", "Condición")}><SelectInput id="vehicleCondition" className="h-11 rounded-lg text-base" value={v.vehicleCondition ?? ""} onChange={e => set("vehicleCondition", e.target.value)}><option value="">—</option>{[["excellent","Excellent","Excelente"],["good","Good","Buena"],["fair","Fair","Regular"],["poor","Poor","Mala"],["inoperable","Inoperable","No operativo"]].map(([key,en,es]) => <option key={key} value={key}>{w(en,es)}</option>)}</SelectInput></Field>
          </div>
        </ShipmentSection> : <ShipmentSection title={w("Freight load information", "Información de la carga")}>
          {input("commodity", w("Commodity description", "Descripción de la mercancía"), { maxLength:120 })}
          <Field id="freightCategory" label={w("Commodity category", "Categoría de mercancía")}><SelectInput id="freightCategory" className="h-11 rounded-lg text-base" value={v.freightCategory} onChange={e => set("freightCategory",e.target.value)}>{FREIGHT_CATEGORIES.map(([key,en,es]) => <option key={key} value={key}>{w(en,es)}</option>)}</SelectInput></Field>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{FREIGHT_NUMBERS.map(([key,en,es,max], i) => <div key={key}>{input(key, w(en,es) + (i ? ` (${t("optional")})` : ""), {type:"number",min:i?0:1,max,step:1,inputMode:"numeric"})}</div>)}</div>
        </ShipmentSection>}
        <ShipmentSection title={w("Pickup & delivery", "Recogida y entrega")}>
          {place("origin", t("pickup"))}{place("dest", t("delivery"))}
          <Field id="transportNotes" label={w("Driver instructions / special handling", "Instrucciones / manejo especial")}><textarea id="transportNotes" rows={3} maxLength={1000} value={v.transportNotes ?? ""} onChange={e => set("transportNotes",e.target.value)} className="w-full rounded-lg border border-hd-gold/30 bg-[#1B222E] p-3 text-sm" /></Field>
        </ShipmentSection>
        <ShipmentSection title={w("Equipment & dispatch", "Equipo y despacho")}>
          <Field id="equipment" label={t("equipment")}><SelectInput id="equipment" className="h-11 rounded-lg text-base" value={v.equipment} onChange={e => set("equipment",e.target.value)}>{EQUIPMENT.map(e => <option key={e} value={e}>{t(e)}</option>)}</SelectInput></Field>
          {trucks.length === 0 ? <div className="rounded-xl border border-hd-gold/40 p-3">
            <p className="text-sm font-semibold">{w("Start your shipment now", "Empieza tu envío ahora")}</p>
            <p className="mt-1 text-sm text-[#C7CCD3]">{w("Add a truck before dispatching. A separate trailer or driver account is not required.", "Agrega un camión antes de despachar. No necesitas remolque ni una cuenta de conductor separada.")}</p>
            <button type="button" className="mt-3 rounded-lg border border-hd-gold/40 px-3 py-2 text-sm font-semibold text-hd-gold-hi" onClick={() => setShowTruckSetup(x => !x)} aria-expanded={showTruckSetup}>{showTruckSetup ? w("Hide truck setup", "Ocultar configuración del camión") : t("addTruck")}</button>

          </div> : single ? <p className="flex items-center gap-2 text-sm"><Truck className="size-4 text-hd-gold-hi"/>#{trucks[0].unitNumber} · {driverName(snapshot, assignment.driverId, t)}</p> : <div className="grid gap-3 sm:grid-cols-2">
            <Field id="truckId" label={t("truck")}><SelectInput id="truckId" className="h-11 rounded-lg text-base" value={v.truckId ?? ""} onChange={e => { const truck = trucks.find(u => u.id === e.target.value); setV(old => ({...old, truckId:e.target.value, driverId:truck?.driverId || old.driverId || ""})); }}><option value="">{t("choose")}</option>{trucks.filter(u=>u.status!=="maintenance").map(u => <option key={u.id} value={u.id}>#{u.unitNumber}{u.onLoad ? ` · ${t("onLoad")}` : ""}</option>)}</SelectInput></Field>
            <Field id="driverId" label={t("driver")}><SelectInput id="driverId" className="h-11 rounded-lg text-base" value={v.driverId ?? ""} onChange={e => set("driverId",e.target.value)}><option value="">{t("choose")}</option><DriverOptions snapshot={snapshot} t={t}/></SelectInput></Field>
          </div>}
        </ShipmentSection>
        <ShipmentSection title={w("Revenue & mileage", "Ingresos y millas")}>
          <div className="grid gap-3 sm:grid-cols-3">{input("rate",t("grossRate"),{type:"number",min:0,step:"0.01",inputMode:"decimal"})}{input("loadedMiles",t("loadedMiles"),{type:"number",min:0,step:1,inputMode:"numeric"})}{input("deadheadMiles",t("deadheadMiles"),{type:"number",min:0,step:1,inputMode:"numeric"})}</div>
        </ShipmentSection>
        <ShipmentSection title={w("Customer & reference", "Cliente y referencia")}><ContactFields value={contact} onChange={setContact} connected={snapshot.sending.email || snapshot.sending.sms} t={t}/></ShipmentSection>
        <ShipmentSection title={w("Dispatch readiness", "Preparación del despacho")}>
          <ul className="space-y-3">{checks.map(row => <li key={row.label} className="flex items-center justify-between gap-2 text-sm"><span>{row.label}</span><span className={row.ok ? "font-semibold text-[#34C759]" : "font-semibold text-[#FCA5A5]"}>{row.ok ? w("Ready", "Listo") : w("Missing", "Falta")}</span></li>)}</ul>
        </ShipmentSection>
      </div>
      <aside className="min-w-0 space-y-3 lg:sticky lg:top-20" aria-label={w("Shipment summary", "Resumen del envío")}>
        <Card className="space-y-4 rounded-xl p-5">
          <h2 className="font-bold">{w("Shipment revenue", "Ingresos del envío")}</h2>
          <p className="text-3xl font-black tabular-nums text-hd-gold-hi">{Number.isFinite(rateCents) && rateCents > 0 ? money(rateCents,2) : "—"}</p>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-2"><dt>{t("loadedMiles")}</dt><dd>{v.loadedMiles && Number.isFinite(loadedMiles) ? `${loadedMiles} mi` : "—"}</dd></div>
            <div className="flex justify-between gap-2"><dt>{t("deadheadMiles")}</dt><dd>{v.deadheadMiles && Number.isFinite(deadheadMiles) ? `${deadheadMiles} mi` : "—"}</dd></div>
            <div className="flex justify-between gap-2 border-t border-hd-gold/20 pt-2"><dt>{w("Revenue per total mile", "Ingresos por milla total")}</dt><dd className="font-bold text-hd-gold-hi">{rpm > 0 ? money(rpm,2) : "—"}</dd></div>
          </dl>
          <p className="text-xs text-[#C7CCD3]">{w("Gross revenue, not profit. Miles are entered by you.", "Ingresos brutos, no ganancia. Tú ingresas las millas.")}</p>
        </Card>
        <Card className="space-y-3 rounded-xl p-5"><h2 className="flex items-center gap-2 font-bold"><MapPin className="size-4 text-hd-gold-hi"/>{w("Route", "Ruta")}</h2><p className="break-words text-sm">{[v.originCity,v.originState].filter(Boolean).join(", ") || w("Awaiting pickup", "Falta recogida")} → {[v.destCity,v.destState].filter(Boolean).join(", ") || w("Awaiting destination", "Falta destino")}</p><p className="text-sm text-[#C7CCD3]">{w("Equipment", "Equipo")}: {EQUIPMENT.includes(v.equipment as typeof EQUIPMENT[number]) ? t(v.equipment as typeof EQUIPMENT[number]) : "—"}</p></Card>
        <Card className="space-y-3 rounded-xl p-5"><h2 className="font-bold">{w("Dispatch readiness", "Preparación del despacho")}</h2><p className="text-2xl font-bold tabular-nums">{checks.length-missing.length}/{checks.length}</p><progress className="h-2 w-full accent-hd-gold" value={checks.length-missing.length} max={checks.length}/><p className="text-sm text-[#C7CCD3]">{ready ? w("Ready to dispatch.", "Listo para despachar.") : w("Complete the missing fields before dispatch.", "Completa los datos faltantes antes de despachar.")}</p></Card>
      </aside>
    </div>
    <Dialog.Root open={preview} onOpenChange={setPreview}>
      <Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-black/70"/>
      <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[85dvh] w-[calc(100%_-_2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border border-hd-gold/40 bg-[#141A24] p-5 text-[#F4F1EA]">
        <Dialog.Title className="text-xl font-bold">{w("Shipment preview", "Vista previa del envío")}</Dialog.Title>
        <dl className="mt-4 space-y-3 text-sm">{[[w("Cargo","Carga"),kind==="auto"?[v.year,v.make,v.model,vin].filter(Boolean).join(" · ") : [v.commodity,v.freightWeightLbs ? v.freightWeightLbs+" lb" : ""].filter(Boolean).join(" · ")],[w("Pickup","Recogida"),[v.originStreet,v.originCity,v.originState,v.pickupDate].filter(Boolean).join(" · ")],[w("Delivery","Entrega"),[v.destStreet,v.destCity,v.destState,v.deliveryDate].filter(Boolean).join(" · ")],[w("Gross revenue","Ingresos brutos"),Number.isFinite(rateCents)&&rateCents>0?money(rateCents,2):"—"],[w("Truck","Camión"),trucks.find(x=>x.id===assignment.truckId)?.unitNumber],[w("Customer","Cliente"),contact.contactName]].map(([label,value]) => <div className="border-b border-hd-gold/15 pb-2" key={label}><dt className="text-[#C7CCD3]">{label}</dt><dd className="mt-1 font-semibold">{value || "—"}</dd></div>)}</dl>
        <Dialog.Description className="mt-4 text-sm">{w("Preview only. No shipment has been created.", "Solo vista previa. No se ha creado ningún envío.")}</Dialog.Description>
        <GoldButton type="button" className="mt-4 h-11 rounded-lg" onClick={() => setPreview(false)}>{w("Close preview", "Cerrar vista previa")}</GoldButton>
      </Dialog.Content></Dialog.Portal>
    </Dialog.Root>
    <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-hd-gold/25 bg-[#0F1A2B] px-4 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-6" aria-label={w("Shipment actions", "Acciones del envío")}>
      <div className="mx-auto flex max-w-[1800px] flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 text-xs text-[#C7CCD3]" aria-live="polite">{error || serverError ? <span className="text-[#FCA5A5]" role="alert">{error || serverError}</span> : ready ? w("All required fields ready.", "Todos los datos requeridos están listos.") : `${w("Missing", "Faltan")}: ${missing.length} · ${missing[0]?.label ?? ""}`}</div>
        <div className="flex flex-wrap items-center gap-2">
          {onDraft && !lead && <button type="button" className="rounded-lg border border-hd-gold/25 px-3 py-2 text-sm" onClick={() => { onDraft(currentDraft()); setSaved(true); onSaveDraft?.(); }}>{saved ? w("Draft saved", "Borrador guardado") : w("Save Draft", "Guardar borrador")}</button>}
          <button type="button" className="inline-flex items-center gap-2 rounded-lg border border-hd-gold/40 px-3 py-2 text-sm font-semibold" onClick={() => setPreview(true)}><Eye className="size-4"/>{w("Preview", "Vista previa")}</button>
          <GoldButton type="submit" loading={busy} disabled={!ready} className="h-11 w-auto flex-1 rounded-lg px-4 text-sm shadow-none sm:flex-none">{w("Create & dispatch load", "Crear y despachar carga")}</GoldButton>
        </div>
      </div>
    </footer>
  </form></>;
}
export function UnitForm({
  snapshot,
  kind: initial,
  fixedKind = false,
  existing,
  lang = "en",
  t,
  act,
  onDone,
}: {
  snapshot: FleetSnapshot;
  kind: "truck" | "trailer";
  fixedKind?: boolean;
  existing?: FleetUnit;
  lang?: Lang;
  t: T;
  act: Act;
  onDone: () => void;
}) {
  const [v, setV] = useState<ShipmentValues>({ kind: initial, ...existing?.details, unitNumber:existing?.unitNumber ?? "", specs:existing?.specs ?? "", driverId:existing?.driverId ?? "" });
  const w = (en:string,es:string) => workspaceLabel(lang,en,es);
  const [busy, setBusy] = useState(false);
  const set = (key: string, value: string) => setV((old) => ({ ...old, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const ok = await act({ ...v, specs:v.specs || [v.year,v.make,v.model,v.trailerType].filter(Boolean).join(" "), action: existing ? "editUnit" : "addUnit", ...(existing ? {id:existing.id} : {}) });
    setBusy(false);
    if (ok) onDone();
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {!fixedKind && !existing && <Field id="kind" label={t("equipment")}>
        <SelectInput id="kind" value={v.kind} onChange={(e) => set("kind", e.target.value)}>
          <option value="truck">{t("truck")}</option>
          <option value="trailer">{t("trailer")}</option>
        </SelectInput>
      </Field>}
      <Field id="unitNumber" label={t("unit")}>
        <TextInput id="unitNumber" required maxLength={20} value={v.unitNumber ?? ""} onChange={(e) => set("unitNumber", e.target.value)} />
      </Field>
      <Field id="specs" label={t("specs")}>
        <TextInput id="specs" maxLength={120} value={v.specs ?? ""} onChange={(e) => set("specs", e.target.value)} />
      </Field>
      <p className="text-sm text-[#C7CCD3]">{w("Only the unit number is required. Add details when available.","Solo se requiere el número de unidad. Agrega detalles cuando estén disponibles.")}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {([
          ["make","Make","Marca"],["model","Model","Modelo"],["year","Year","Año"],
          ...(v.kind === "truck" ? [["truckType","Truck type","Tipo de camión"],["rearWheelSetup","Rear wheel setup","Ruedas traseras"],["fuelType","Fuel type","Combustible"],["mpgEmpty","MPG empty","MPG vacío"],["mpgLoaded","MPG loaded","MPG cargado"],["mpgTowing","MPG towing","MPG remolcando"],["tankGallons","Tank size (gal)","Tanque (gal)"],["odometer","Odometer","Odómetro"]] : [["trailerType","Trailer type","Tipo de remolque"],["carCapacity","Vehicle capacity (if applicable)","Capacidad de vehículos"]]),
          ["vin","VIN","VIN"],["plate","Plate","Matrícula"],["registrationState","Registration state","Estado de registro"],["registrationType","Registration type","Tipo de registro"],["registrationExpiration","Registration expiration","Vencimiento de registro"],["inspectionExpiration","Inspection expiration","Vencimiento de inspección"],["notes","Notes","Notas"]
        ]).map(([key,en,es]) => <Field key={key} id={key} label={w(en,es)}>
          {key==="rearWheelSetup" || key==="fuelType" || key==="registrationType" ? <SelectInput id={key} value={v[key] ?? ""} onChange={e=>set(key,e.target.value)}>
            <option value="">—</option>
            {(key==="rearWheelSetup" ? ["Single Rear Wheel","Dually"] : key==="fuelType" ? ["Diesel","Gas","Electric","Other"] : ["Standard","Permanent"]).map(option=><option key={option} value={option}>{option}</option>)}
          </SelectInput> : <TextInput id={key} type={key.endsWith("Expiration") ? "date" : "text"} maxLength={key==="notes"?1000:120} value={v[key] ?? ""} onChange={e=>set(key,e.target.value)} />}
        </Field>)}
      </div>
      {(
        <Field id="unitDriver" label={t("defaultDriver")}>
          <SelectInput id="unitDriver" value={v.driverId ?? ""} onChange={(e) => set("driverId", e.target.value)}>
            <option value="">—</option>
            <DriverOptions snapshot={snapshot} t={t} />
          </SelectInput>
        </Field>
      )}
      <GoldButton type="submit" loading={busy}>
        {existing ? w("Save changes","Guardar cambios") : t("add")}
      </GoldButton>
    </form>
  );
}

export async function jpeg(file: File): Promise<Blob> {
  let image: ImageBitmap | HTMLImageElement;
  let previewUrl = "";
  try {
    try {
      image = await createImageBitmap(file);
    } catch {
      // Safari and some camera formats cannot be decoded with createImageBitmap.
      previewUrl = URL.createObjectURL(file);
      image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Could not read that photo. Choose a JPEG or PNG."));
        img.src = previewUrl;
      });
    }
    const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
    const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
    if (!width || !height) throw new Error("Could not read that photo.");
    const scale = Math.min(1, 1600 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not prepare the photo.");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    if ("close" in image) image.close();
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not prepare the photo."))), "image/jpeg", 0.8),
    );
  } finally {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }
}

function PrivateImage({ user, loadId, fileKey, alt, className, lang, quickEvidence = false }: { user: User; loadId: string; fileKey: string; alt: string; className: string; lang: Lang; quickEvidence?: boolean }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const w = (en: string, es: string) => workspaceLabel(lang, en, es);
  useEffect(() => {
    let made = "";
    let live = true;
    setUrl("");
    setFailed(false);
    void (async () => {
      const res = await fetch(`/api/fleet/file?id=${encodeURIComponent(loadId)}&key=${encodeURIComponent(fileKey)}${quickEvidence ? "&quickEvidence=1" : ""}`, {
        headers: { authorization: `Bearer ${await user.getIdToken()}` },
      });
      if (!res.ok) throw new Error("Evidence could not be loaded.");
      const blob = await res.blob();
      if (!live) return;
      made = URL.createObjectURL(blob);
      setUrl(made);
    })().catch(() => { if (live) setFailed(true); });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [user, loadId, fileKey, attempt, quickEvidence]);
  if (failed) return <button type="button" onClick={() => setAttempt(n => n + 1)} className={`${className} grid place-items-center bg-[#1B222E] p-1 text-xs`}>{w("Retry image", "Reintentar imagen")}</button>;
  return url ? <img src={url} alt={alt} className={className} /> : <div className={`${className} animate-pulse bg-[#1B222E]`} role="status" aria-label={w("Loading evidence", "Cargando evidencia")} />;
}

export function SignoffSection({
  user, load, phase, t, lang, onSnapshot, onQuickUpload, quickConfirmation,
}: {
  user: User;
  load: Pick<FleetLoad,"id"|"status"|"pickup"|"delivery">;
  phase: Phase;
  t: T;
  lang: Lang;
  onSnapshot?: (next: FleetSnapshot) => void;
  onQuickUpload?: (form: FormData) => Promise<void>;
  quickConfirmation?: { confirmedAt: string; onConfirm: () => Promise<void> };
}) {
  const w = (en: string, es: string) => workspaceLabel(lang, en, es);
  const data = load[phase];
  const locked = phase === "delivery" && deliveryEvidenceLocked(load.status);
  const complete = phaseComplete(data);
  const signed = signatureRecorded(data);
  const confirmedAt = onQuickUpload ? quickConfirmation?.confirmedAt ?? "" : photoEvidenceConfirmed(data) ? data.photoConfirmedAt ?? "" : "";
  const confirmation = onQuickUpload ? quickConfirmation : {
    confirmedAt,
    onConfirm: async () => {
      if (!onSnapshot) throw new Error("Evidence destination is not configured.");
      onSnapshot(await operatorFetch<FleetSnapshot>(user, "/api/fleet", { method: "POST", body: JSON.stringify({action:"confirmEvidence", id:load.id, phase, photoIds:data.photos.map(p=>p.id)}) }));
    },
  };
  const canAddPhoto = !locked && canAddEvidencePhoto(data) && !confirmedAt;
  const supplemental = Boolean(data.signedAt && !data.photos.length && signed);
  const remaining = supplemental ? 1 : MAX_PHASE_PHOTOS - data.photos.length;
  const signerLabel = phase === "pickup" ? w("Pickup shipper / dealer name", "Nombre del embarcador / concesionario") : w("Delivery receiver name", "Nombre de quien recibe");
  const signatureLabel = phase === "pickup" ? w("Pickup shipper / dealer signature", "Firma del embarcador / concesionario") : w("Delivery receiver signature", "Firma de quien recibe");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const pad = useRef<HTMLCanvasElement>(null);
  const drawn = useRef(false);
  const inFlight = useRef(false);

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - rect.left) * e.currentTarget.width) / rect.width, ((e.clientY - rect.top) * e.currentTarget.height) / rect.height] as const;
  }
  function start(e: React.PointerEvent<HTMLCanvasElement>) {
    if (inFlight.current) return;
    const ctx = e.currentTarget.getContext("2d");
    if (!ctx) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    ctx.strokeStyle = "#0A0C10";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(...point(e));
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId) || inFlight.current) return;
    const ctx = e.currentTarget.getContext("2d");
    ctx?.lineTo(...point(e));
    ctx?.stroke();
    drawn.current = true;
  }
  function end(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  }
  function clear() {
    const canvas = pad.current;
    if (canvas) canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    drawn.current = false;
  }

  async function upload(blob: Blob, kind: "photo" | "signature") {
    const form = new FormData();
    form.set("id", load.id);
    form.set("phase", phase);
    form.set("kind", kind);
    form.set("signerName", kind === "signature" ? name.trim() : "");
    form.set("file", new File([blob], kind === "photo" ? "photo.jpg" : "signature.png", { type: blob.type }));
    if (onQuickUpload) await onQuickUpload(form);
    else if (onSnapshot) onSnapshot(await operatorFetch<FleetSnapshot>(user, "/api/fleet/file", { method: "POST", body: form }));
    else throw new Error("Evidence destination is not configured.");
  }

  async function run(work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setProgress("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("retry"));
      setProgress("");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function choosePhotos(files: File[]) {
    if (!files.length || !canAddPhoto || inFlight.current) return;
    if (files.length > remaining) {
      setError(w(`Choose up to ${remaining} more photos.`, `Elige hasta ${remaining} fotos más.`));
      return;
    }
    void run(async () => {
      for (const [i, file] of files.entries()) {
        setProgress(w(`Uploading photo ${i + 1} of ${files.length}…`, `Subiendo foto ${i + 1} de ${files.length}…`));
        await upload(await jpeg(file), "photo");
      }
      setProgress(w("Photo evidence saved.", "Evidencia fotográfica guardada."));
    });
  }

  function sign() {
    const canvas = pad.current;
    if (!confirmedAt) { setError(w("Confirm photo evidence before signing.","Confirma las fotos antes de firmar.")); return; }
    if (!data.photos.length || locked || data.signedAt) {
      setError(w("Save at least one photo before signing.", "Guarda al menos una foto antes de firmar."));
      return;
    }
    if (!canvas || !drawn.current || name.trim().length < 2) {
      setError(t("needSignature"));
      return;
    }
    void run(async () => {
      setProgress(w("Saving signature…", "Guardando firma…"));
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error("Could not prepare the signature.")), "image/png"));
      await upload(blob, "signature");
      setProgress(w("Signature saved.", "Firma guardada."));
    });
  }

  return (
    <section className="rounded-[18px] border border-hd-gold/40 bg-[#141A24] p-4" aria-label={evidenceTitle(phase, lang)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold">{evidenceTitle(phase, lang)}</h3>
        {complete && <span className="flex items-center gap-1 text-xs font-bold text-emerald-300"><Check className="size-4" />{w("Evidence complete", "Evidencia completa")}</span>}
      </div>
      {locked ? (
        <p className="mt-3 rounded-lg bg-[#0A0C10]/40 p-3 text-sm text-[#C7CCD3]">{w("Complete pickup photos and signature, then mark picked up to unlock delivery evidence.", "Completa las fotos y firma de recogida y marca la carga como recogida para habilitar la evidencia de entrega.")}</p>
      ) : (
        <>
          <div className="mt-4 flex items-center justify-between gap-2">
            <h4 className="font-semibold text-hd-gold-hi">{w("Photo evidence", "Evidencia fotográfica")}</h4>
            <span className="text-xs text-[#C7CCD3]">{data.photos.length} / {MAX_PHASE_PHOTOS}</span>
          </div>
          {supplemental && <p className="mt-2 text-xs text-amber-300">{w("This older signed record has no photos. Add one supplemental photo; the original signature and time will be preserved.", "Este registro firmado anterior no tiene fotos. Agrega una foto adicional; se conservarán la firma y hora originales.")}</p>}
          {!data.photos.length && !supplemental && <p className="mt-2 text-sm text-[#C7CCD3]">{w("Photograph the vehicle or cargo condition before signing (at least one photo).", "Fotografía el estado del vehículo o carga antes de firmar (al menos una foto).")}</p>}
          {data.photos.length > 0 && <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {data.photos.map((p, i) => (
              <figure key={p.id} className="min-w-0">
                <PrivateImage quickEvidence={Boolean(onQuickUpload)} user={user} loadId={load.id} fileKey={p.key} alt={`${t(phase)} ${i + 1}`} className="aspect-square w-full rounded-lg object-cover" lang={lang} />
                <figcaption className="mt-1 text-[10px] text-[#C7CCD3]">{p.at ? new Date(p.at).toLocaleString(lang === "es" ? "es-US" : "en-US") : ""}</figcaption>
              </figure>
            ))}
          </div>}
          {canAddPhoto && <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg bg-gold px-3 text-sm font-bold text-[#0A0C10] has-[:disabled]:opacity-60">
              <Camera className="size-5" /> {t("capturePhoto")}
              <input type="file" aria-label={w("Take photo with camera", "Tomar foto con cámara")} accept="image/*" capture="environment" className="sr-only" disabled={busy}
                onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ""; choosePhotos(files); }} />
            </label>
            <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border border-hd-gold/40 px-3 text-sm font-semibold text-hd-gold-hi has-[:disabled]:opacity-60">
              <Upload className="size-5" /> {w("Add photos", "Agregar fotos")}
              <input type="file" aria-label={w("Add photos from device", "Agregar fotos del dispositivo")} accept="image/*" multiple className="sr-only" disabled={busy}
                onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ""; choosePhotos(files); }} />
            </label>
          </div>}
          {confirmation && !confirmedAt && !data.signedAt ? (
            <div className="mt-5 space-y-3 border-t border-hd-gold/20 pt-4">
              <p className="text-sm text-[#C7CCD3]">{w("Review all photos. Confirm when the evidence is complete; this seals the photo set and opens the customer signature.","Revisa todas las fotos. Confirma cuando la evidencia esté completa; esto sella las fotos y abre la firma del cliente.")}</p>
              <GoldButton type="button" disabled={!data.photos.length} loading={busy} onClick={()=>void run(async()=>{await confirmation.onConfirm();setProgress(w("Evidence confirmed. Signature unlocked.","Evidencia confirmada. Firma habilitada."));})}>{w("Confirm evidence complete","Confirmar evidencia completa")}</GoldButton>
            </div>
          ) : (<div className="mt-5 border-t border-hd-gold/20 pt-4">
            {confirmedAt && <p className="mb-2 text-sm text-emerald-300">{w("Photo evidence confirmed","Evidencia fotográfica confirmada")}</p>}
            <h4 className="font-semibold text-hd-gold-hi">{signatureLabel}</h4>
            {data.signedAt ? (
              <div className="mt-3">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-300"><Check className="size-4" />{t("signedBy")} {data.signerName} · {new Date(data.signedAt).toLocaleString(lang === "es" ? "es-US" : "en-US")}</p>
                {data.signatureKey ? <PrivateImage quickEvidence={Boolean(onQuickUpload)} user={user} loadId={load.id} fileKey={data.signatureKey} alt={signatureLabel} className="mt-2 h-24 w-full rounded-lg bg-[#F4F1EA] object-contain" lang={lang} /> : <p className="mt-2 text-xs text-amber-300">{w("Signature image is missing from this older record.", "Falta la imagen de firma en este registro anterior.")}</p>}
              </div>
            ) : !data.photos.length ? (
              <p className="mt-2 rounded-lg border border-hd-gold/20 p-3 text-sm text-[#C7CCD3]">{w("Save at least one photo above to unlock the signature.", "Guarda al menos una foto arriba para habilitar la firma.")}</p>
            ) : (
              <div className="mt-3 flex flex-col gap-2">
                <label className="text-sm font-semibold" htmlFor={`${phase}-signer`}>{signerLabel}</label>
                <TextInput id={`${phase}-signer`} maxLength={80} placeholder={t("signerName")} value={name} disabled={busy} onChange={e => setName(e.target.value)} />
                <p className="text-xs text-[#C7CCD3]">{w("Sign in the box using a finger, stylus, or mouse. Saving seals this phase's photos and signature.", "Firma en el recuadro con dedo, lápiz o ratón. Al guardar se sellan las fotos y la firma de esta etapa.")}</p>
                <canvas ref={pad} width={900} height={300} aria-label={signatureLabel} onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} className="h-36 w-full touch-none rounded-xl border border-white/40 bg-[#F4F1EA] sm:h-44" />
                <div className="flex gap-2">
                  <button type="button" disabled={busy} onClick={clear} className="rounded-lg border border-hd-gold/30 px-4 text-sm font-semibold disabled:opacity-60">{t("clear")}</button>
                  <GoldButton type="button" loading={busy} onClick={sign} className="h-12 rounded-lg text-sm">{w("Save signature", "Guardar firma")}</GoldButton>
                </div>
              </div>
            )}
          </div>)}
        </>
      )}
      {progress && <p role="status" className="mt-3 flex items-center gap-2 text-sm text-[#C7CCD3]">{busy && <Loader2 className="size-4 animate-spin" />}{progress}</p>}
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-[#E5484D]">{error}</p>}
    </section>
  );
}
