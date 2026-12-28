import type { User } from "firebase/auth";
import { Camera, Check, Loader2, ScanLine, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { GoldButton } from "@/components/hd/brand";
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
import { canAddEvidencePhoto, deliveryEvidenceLocked, MAX_PHASE_PHOTOS, phaseComplete, signatureRecorded } from "@/lib/evidence";
import { evidenceTitle } from "@/components/hd/fleet/evidence";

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

type Values = Record<string, string>;

export function LoadForm({
  snapshot,
  trucks,
  single,
  t,
  act,
  onDone,
  lead,
  lang = "en",
  draft,
  onDraft,
  draftStored = true,
}: {
  snapshot: FleetSnapshot;
  trucks: FleetUnit[];
  single: boolean;
  t: T;
  act: Act;
  onDone: () => void;
  lead?: Lead;
  lang?: Lang;
  draft?: TransportDraft | null;
  onDraft?: (draft: TransportDraft) => void;
  draftStored?: boolean;
}) {
  const today = isoDate(new Date());
  const w = (en: string, es: string) => workspaceLabel(lang, en, es);
  const [v, setV] = useState<Values>(() => draft?.values ?? { pickupDate: today, deliveryDate: today, equipment: "wedge3", commodity: lead?.cargo ?? "" });
  const [contact, setContact] = useState(() =>
    draft?.contact ?? contactValues(lead && { name: lead.contactName, email: lead.email, phone: lead.phone, lang: lead.lang, autoSend: false }),
  );
  const [scanning, setScanning] = useState(false);
  const [showTruckSetup, setShowTruckSetup] = useState(false);
  const draftMarker = useRef(JSON.stringify([v, contact]));
  const [hasDraft, setHasDraft] = useState(Boolean(draft));
  useEffect(() => {
    const marker = JSON.stringify([v, contact]);
    if (!onDraft || marker === draftMarker.current) return;
    draftMarker.current = marker;
    setHasDraft(true);
    onDraft({ values: v, contact, updatedAt: new Date().toISOString() });
  }, [v, contact, onDraft]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [decoded, setDecoded] = useState("");
  const set = (key: string, value: string) => setV((old) => ({ ...old, [key]: value }));
  const rateCents = Math.round(Number(v.rate || 0) * 100);
  const loadedMiles = Math.round(Number(v.loadedMiles || 0));
  const deadheadMiles = Math.round(Number(v.deadheadMiles || 0));
  const rpm = ratePerMileCents({ rateCents, loadedMiles, deadheadMiles });
  const vin = (v.vin ?? "").toUpperCase();

  useEffect(() => {
    if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return;
    let live = true;
    void fetch(`/api/vin/${vin}`)
      .then(async (res) => (res.ok ? ((await res.json()) as { year: string; make: string; model: string; trim?: string | null }) : null))
      .then((result) => {
        if (!live || !result) return;
        setV((old) => ({ ...old, year: result.year, make: result.make, model: result.model, vehicleTrim: old.vehicleTrim || result.trim || "" }));
        setDecoded(vin);
      })
      .catch((e: unknown) => console.warn("vin lookup failed", e));
    return () => {
      live = false;
    };
  }, [vin]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const truckId = single ? (trucks[0]?.id ?? "") : (v.truckId ?? "");
    const driverId = single ? trucks[0]?.driverId || OWNER_DRIVER : (v.driverId ?? "");
    const need = ["originCity", "originState", "destCity", "destState", "pickupDate", "deliveryDate"];
    if (need.some((k) => !v[k]?.trim()) || !rateCents || !loadedMiles || !truckId || !driverId) {
      setError(t("required"));
      return;
    }
    setBusy(true);
    setError("");
    const ok = await act({ ...v, ...contact, leadId: lead?.id ?? "", action: "createLoad", vin, rateCents, loadedMiles, deadheadMiles, truckId, driverId });
    setBusy(false);
    if (ok) onDone();
  }

  const input = (key: string, label: string, extra: Partial<React.ComponentProps<typeof TextInput>> = {}) => (
    <Field id={key} label={label}>
      <TextInput id={key} className="min-w-0 px-3 text-[16px]" value={v[key] ?? ""} onChange={(e) => set(key, e.target.value)} {...extra} />
    </Field>
  );
  const place = (prefix: "origin" | "dest", label: string) => (
    <fieldset className="space-y-3 rounded-2xl border border-hd-gold/25 bg-[#141A24] p-3">
      <legend className="px-1 font-semibold text-hd-gold-hi">{label}</legend>
      {input(`${prefix}Business`, w("Business or dealership (optional)","Empresa o concesionario (opcional)"), { maxLength: 120 })}
      {input(`${prefix}Street`, w("Street address","Dirección"), { maxLength: 160 })}
      <div className="grid grid-cols-[minmax(0,1fr)_70px_78px] gap-2">
        {input(`${prefix}City`, t("city"))}
        {input(`${prefix}State`, t("state"), { maxLength: 2, autoCapitalize: "characters" })}
        {input(`${prefix}Zip`, "ZIP", { maxLength: 10, inputMode: "numeric" })}
      </div>
      {input(`${prefix}ContactName`, w("Site contact name (optional)","Contacto en sitio (opcional)"), { maxLength: 100 })}
      {input(`${prefix}ContactPhone`, w("Site contact phone (optional)","Teléfono en sitio (opcional)"), { maxLength: 30, type: "tel" })}
      {when(prefix === "origin" ? "pickup" : "delivery")}
    </fieldset>
  );
  const when = (prefix: "pickup" | "delivery") => (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1.4fr_1fr_1fr]">
      <div className="col-span-2 sm:col-span-1">{input(`${prefix}Date`, `${t(prefix)} · ${t("date")}`, { type: "date" })}</div>
      {input(`${prefix}Start`, t("from"), { type: "time" })}
      {input(`${prefix}End`, t("to"), { type: "time" })}
    </div>
  );

  return (
    <>
    {trucks.length === 0 && (
      <section className="mb-4 rounded-xl border border-hd-gold/40 bg-[#141A24] p-3">
        <p className="text-sm font-semibold">{w("Start your shipment now", "Empieza tu envío ahora")}</p>
        <p className="mt-1 text-xs text-[#C7CCD3]">{w("Fill in shipment details below. Add a truck before dispatching; you do not need a trailer or a separate driver account.", "Completa los datos del envío abajo. Agrega un camión antes de despachar; no necesitas remolque ni una cuenta de conductor separada.")}</p>
        <button type="button" className="mt-3 rounded-lg border border-hd-gold/40 px-3 py-2 text-sm font-semibold text-hd-gold-hi" onClick={() => setShowTruckSetup(value => !value)} aria-expanded={showTruckSetup}>{showTruckSetup ? w("Hide truck setup", "Ocultar configuración del camión") : t("addTruck")}</button>
        {showTruckSetup && <div className="mt-3"><UnitForm snapshot={snapshot} kind="truck" fixedKind t={t} act={act} onDone={() => setShowTruckSetup(false)} /></div>}
      </section>
    )}
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {lead && (
        <p className="rounded-[14px] border border-hd-gold/40 bg-[#141A24] px-4 py-3 text-[14px]">
          {t("directLead")}: {lead.pickup} → {lead.delivery}
        </p>
      )}
      {hasDraft && onDraft && <p role="status" className="rounded-xl border border-hd-gold/25 bg-[#141A24] px-3 py-2 text-xs text-[#C7CCD3]">{draftStored ? w("Draft saved in this browser tab. Resume in Transports > Drafts.","Borrador guardado en esta pestaña.") : w("Draft in memory only.","Borrador solo en memoria.")}</p>}
      <h3 className="text-[16px] font-semibold text-hd-gold-hi">{w("Vehicle","Vehículo")}</h3>
      <GoldButton type="button" className="h-12 text-sm" onClick={() => setScanning(s => !s)}><ScanLine className="size-5" />{scanning ? w("Close VIN scanner","Cerrar escáner") : w("Scan VIN with Camera","Escanear VIN con cámara")}</GoldButton>
      {scanning && <VinScan onUse={(nextVin, result) => { setV(old => ({ ...old, vin: nextVin, ...(result ?? {}) })); setScanning(false); }} />}
      {input("vin", `${t("vin")} (${t("optional")})`, { maxLength: 17, autoCapitalize: "characters" })}
      {decoded === vin && vin ? <p className="-mt-2 text-[13px] font-semibold text-[#34C759]">NHTSA ✓</p> : null}
      <div className="grid grid-cols-3 gap-2">
        {input("year", t("year"), { inputMode: "numeric", maxLength: 4 })}
        {input("make", t("make"))}
        {input("model", t("model"))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {input("vehicleTrim", w("Trim","Versión"), { maxLength: 60 })}
        {input("vehicleBody", w("Body style","Carrocería"), { maxLength: 60 })}
        {input("vehicleDrive", w("Drive type","Tracción"), { maxLength: 40 })}
        {input("vehicleColor", w("Color","Color"), { maxLength: 40 })}
        {input("odometer", w("Odometer (mi)","Odómetro (mi)"), { inputMode: "numeric", maxLength: 12 })}
        <Field id="vehicleCondition" label={w("Condition","Condición")}><SelectInput id="vehicleCondition" value={v.vehicleCondition ?? ""} onChange={e => set("vehicleCondition",e.target.value)}><option value="">—</option>{[["excellent","Excellent","Excelente"],["good","Good","Buena"],["fair","Fair","Regular"],["poor","Poor","Mala"]].map(([key,en,es]) => <option key={key} value={key}>{w(en,es)}</option>)}</SelectInput></Field>
      </div>
      {place("origin", t("pickup"))}
      {place("dest", t("delivery"))}
      <Field id="transportNotes" label={w("Notes / gate codes / special handling","Notas / códigos / manejo especial")}><textarea id="transportNotes" rows={3} maxLength={1000} value={v.transportNotes ?? ""} onChange={e => set("transportNotes",e.target.value)} className="w-full rounded-xl border border-hd-gold/30 bg-[#141A24] p-3 text-sm" /></Field>
      <h3 className="text-[16px] font-semibold text-hd-gold-hi">{w("Dispatch & pricing","Despacho y tarifa")}</h3>
      <Field id="equipment" label={t("equipment")}>
        <SelectInput id="equipment" value={v.equipment} onChange={(e) => set("equipment", e.target.value)}>
          {EQUIPMENT.map((e) => (
            <option key={e} value={e}>
              {t(e)}
            </option>
          ))}
        </SelectInput>
      </Field>
      {input("commodity", `${t("commodity")} (${t("optional")})`)}
      <div className="grid grid-cols-3 gap-2">
        {input("rate", t("grossRate"), { type: "number", min: 0, step: "0.01", inputMode: "decimal" })}
        {input("loadedMiles", t("loadedMiles"), { type: "number", min: 0, inputMode: "numeric" })}
        {input("deadheadMiles", t("deadheadMiles"), { type: "number", min: 0, inputMode: "numeric" })}
      </div>
      <p className="rounded-[14px] border border-hd-gold/40 bg-[#141A24] px-4 py-3 text-[15px] font-semibold" aria-live="polite">
        <span className="text-gold text-[24px] font-black tabular-nums">{rpm ? money(rpm, 2) : "—"}</span> {t("perMile")}
      </p>
      {!single && (
        <div className="grid grid-cols-2 gap-2">
          <Field id="truckId" label={t("truck")}>
            <SelectInput
              id="truckId"
              value={v.truckId ?? ""}
              onChange={(e) => {
                const truck = trucks.find((u) => u.id === e.target.value);
                setV((old) => ({ ...old, truckId: e.target.value, driverId: truck?.driverId || old.driverId || "" }));
              }}
            >
              <option value="">{t("choose")}</option>
              {trucks
                .filter((u) => u.status !== "maintenance")
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    #{u.unitNumber}
                    {u.onLoad ? ` · ${t("onLoad")}` : ""}
                  </option>
                ))}
            </SelectInput>
          </Field>
          <Field id="driverId" label={t("driver")}>
            <SelectInput id="driverId" value={v.driverId ?? ""} onChange={(e) => set("driverId", e.target.value)}>
              <option value="">{t("choose")}</option>
              <DriverOptions snapshot={snapshot} t={t} />
            </SelectInput>
          </Field>
        </div>
      )}
      <ContactFields value={contact} onChange={setContact} connected={snapshot.sending.email || snapshot.sending.sms} t={t} />
      {error && (
        <p role="alert" className="text-[14px] font-medium text-[#E5484D]">
          {error}
        </p>
      )}
      {trucks.length === 0 && <p className="text-sm text-[#C7CCD3]" role="status">{w("Add a truck above to dispatch this shipment. Your unfinished details can remain as a draft in this browser tab.", "Agrega un camión arriba para despachar este envío. Los datos sin terminar pueden quedar como borrador en esta pestaña.")}</p>}
      <GoldButton type="submit" loading={busy} disabled={trucks.length === 0}>
        {w("Create & dispatch load", "Crear y despachar carga")}
      </GoldButton>
    </form>
    </>
  );
}

export function UnitForm({
  snapshot,
  kind: initial,
  fixedKind = false,
  t,
  act,
  onDone,
}: {
  snapshot: FleetSnapshot;
  kind: "truck" | "trailer";
  fixedKind?: boolean;
  t: T;
  act: Act;
  onDone: () => void;
}) {
  const [v, setV] = useState<Values>({ kind: initial });
  const [busy, setBusy] = useState(false);
  const set = (key: string, value: string) => setV((old) => ({ ...old, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const ok = await act({ ...v, action: "addUnit" });
    setBusy(false);
    if (ok) onDone();
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {!fixedKind && <Field id="kind" label={t("equipment")}>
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
      {v.kind === "truck" && (
        <Field id="unitDriver" label={t("defaultDriver")}>
          <SelectInput id="unitDriver" value={v.driverId ?? ""} onChange={(e) => set("driverId", e.target.value)}>
            <option value="">—</option>
            <DriverOptions snapshot={snapshot} t={t} />
          </SelectInput>
        </Field>
      )}
      <GoldButton type="submit" loading={busy}>
        {t("add")}
      </GoldButton>
    </form>
  );
}

async function jpeg(file: File): Promise<Blob> {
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

function PrivateImage({ user, loadId, fileKey, alt, className, lang }: { user: User; loadId: string; fileKey: string; alt: string; className: string; lang: Lang }) {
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
      const res = await fetch(`/api/fleet/file?id=${encodeURIComponent(loadId)}&key=${encodeURIComponent(fileKey)}`, {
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
  }, [user, loadId, fileKey, attempt]);
  if (failed) return <button type="button" onClick={() => setAttempt(n => n + 1)} className={`${className} grid place-items-center bg-[#1B222E] p-1 text-xs`}>{w("Retry image", "Reintentar imagen")}</button>;
  return url ? <img src={url} alt={alt} className={className} /> : <div className={`${className} animate-pulse bg-[#1B222E]`} role="status" aria-label={w("Loading evidence", "Cargando evidencia")} />;
}

export function SignoffSection({
  user, load, phase, t, lang, onSnapshot,
}: {
  user: User;
  load: FleetLoad;
  phase: Phase;
  t: T;
  lang: Lang;
  onSnapshot: (next: FleetSnapshot) => void;
}) {
  const w = (en: string, es: string) => workspaceLabel(lang, en, es);
  const data = load[phase];
  const locked = phase === "delivery" && deliveryEvidenceLocked(load.status);
  const complete = phaseComplete(data);
  const signed = signatureRecorded(data);
  const canAddPhoto = !locked && canAddEvidencePhoto(data);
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
    onSnapshot(await operatorFetch<FleetSnapshot>(user, "/api/fleet/file", { method: "POST", body: form }));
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
                <PrivateImage user={user} loadId={load.id} fileKey={p.key} alt={`${t(phase)} ${i + 1}`} className="aspect-square w-full rounded-lg object-cover" lang={lang} />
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
          <div className="mt-5 border-t border-hd-gold/20 pt-4">
            <h4 className="font-semibold text-hd-gold-hi">{signatureLabel}</h4>
            {data.signedAt ? (
              <div className="mt-3">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-300"><Check className="size-4" />{t("signedBy")} {data.signerName} · {new Date(data.signedAt).toLocaleString(lang === "es" ? "es-US" : "en-US")}</p>
                {data.signatureKey ? <PrivateImage user={user} loadId={load.id} fileKey={data.signatureKey} alt={signatureLabel} className="mt-2 h-24 w-full rounded-lg bg-[#F4F1EA] object-contain" lang={lang} /> : <p className="mt-2 text-xs text-amber-300">{w("Signature image is missing from this older record.", "Falta la imagen de firma en este registro anterior.")}</p>}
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
          </div>
        </>
      )}
      {progress && <p role="status" className="mt-3 flex items-center gap-2 text-sm text-[#C7CCD3]">{busy && <Loader2 className="size-4 animate-spin" />}{progress}</p>}
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-[#E5484D]">{error}</p>}
    </section>
  );
}
