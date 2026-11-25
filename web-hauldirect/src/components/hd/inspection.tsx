import type { User } from "firebase/auth";
import { Camera, Check, MapPin, PenLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { GoldButton } from "@/components/hd/brand";
import { operatorFetch } from "@/components/hd/operator-shell";
import { emptyInspection, PHOTO_LABELS } from "@/lib/haul";
import type { InspectionDraft, InspectionPhoto } from "@/lib/haul";
import { cn } from "@/lib/utils";

type Sync = "synced" | "device" | "waiting";

const STEPS = ["Arrival", "Identity", "Checklist", "Damage", "Signature", "Review"];

export function InspectionFlow({
  user,
  requestId,
  phase,
  vehicle,
  initial,
  vinHint,
  onDone,
}: {
  user: User;
  requestId: string;
  phase: "pickup" | "delivery";
  vehicle: string;
  initial: InspectionDraft | null;
  vinHint: string;
  onDone: () => void;
}) {
  const storageKey = `hd-inspection:${requestId}:${phase}`;
  const [draft, setDraft] = useState<InspectionDraft>(() => initial ?? emptyInspection(phase));
  const [step, setStep] = useState(vinHint ? 1 : 3);
  const [sync, setSync] = useState<Sync>(initial ? "synced" : "device");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (initial) return;
    const saved = readLocal(storageKey);
    if (saved) setDraft((current) => (current.updatedAt ? current : saved));
  }, [initial, storageKey]);

  useEffect(() => {
    if (vinHint) setDraft((current) => ({ ...current, vin: vinHint }));
  }, [vinHint]);

  function update(patch: Partial<InspectionDraft>) {
    setDraft((current) => {
      const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
      localStorage.setItem(storageKey, JSON.stringify(next));
      return next;
    });
    setSync("device");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void push(), 700);
  }

  async function push(next = draft) {
    try {
      await operatorFetch(user, "/api/driver/inspection", { method: "POST", body: JSON.stringify({ id: requestId, draft: next }) });
      setSync("synced");
      setError(null);
    } catch (err) {
      setSync("waiting");
      setError(err instanceof Error ? err.message : "Waiting to sync");
    }
  }

  async function addPhoto(file: File, label: string) {
    setBusy(true);
    try {
      const blob = await shrink(file);
      const body = new FormData();
      body.set("id", requestId);
      body.set("phase", phase);
      body.set("kind", "photo");
      body.set("label", label);
      body.set("file", new File([blob], "photo.jpg", { type: "image/jpeg" }));
      const saved = await operatorFetch<{ photo: InspectionPhoto }>(user, "/api/driver/inspection", { method: "POST", body });
      update({ photos: [...draft.photos, saved.photo] });
      setSync("synced");
    } catch (err) {
      setSync("waiting");
      setError(err instanceof Error ? err.message : "Photo waiting to sync");
    } finally {
      setBusy(false);
    }
  }

  async function capturePlace() {
    if (!navigator.geolocation) {
      update({ locationSource: "typed" });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        update({
          latitude: pos.coords.latitude.toFixed(5),
          longitude: pos.coords.longitude.toFixed(5),
          locationSource: "device",
          locationLabel: draft.locationLabel || "Device location",
        });
      },
      () => update({ locationSource: "typed" }),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  async function finish() {
    setBusy(true);
    setError(null);
    try {
      if (!draft.locationLabel && !draft.latitude) {
        setError("Capture the location, or type the place, before finishing.");
        setStep(3);
        setBusy(false);
        return;
      }
      if (draft.signerName.trim().length < 2) {
        setError("Enter the signer's name.");
        setStep(4);
        setBusy(false);
        return;
      }
      await push({ ...draft, signerName: draft.signerName });
      await operatorFetch(user, "/api/driver/inspection", {
        method: "POST",
        body: JSON.stringify({ action: "sign", id: requestId, phase, signerName: draft.signerName }),
      });
      const next = phase === "pickup" ? "picked_up" : "delivered";
      await operatorFetch(user, "/api/driver/board", {
        method: "POST",
        body: JSON.stringify({
          action: "status",
          id: requestId,
          status: next,
          locationLabel: draft.locationLabel,
          latitude: draft.latitude,
          longitude: draft.longitude,
        }),
      });
      localStorage.removeItem(storageKey);
      onDone();
    } catch (err) {
      setSync("waiting");
      setError(err instanceof Error ? err.message : "Waiting to sync");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <p className="text-[12px] font-semibold tracking-[0.22em] text-[#E8C979]">
          {phase === "pickup" ? "PICKUP" : "DELIVERY"} · STEP {step + 1} OF 6
        </p>
        <SyncChip state={sync} />
      </div>
      <h1 className="mt-2 text-[28px] font-bold tracking-tight">{STEPS[step]}</h1>
      <p className="mt-1 text-[14px] text-[#F4F1EA]/55">{vehicle}</p>
      <div className="mt-4 h-1 overflow-hidden rounded-full bg-[#1B222E]">
        <div className="bg-gold h-full" style={{ width: `${((step + 1) / 6) * 100}%` }} />
      </div>

      <div className="mt-5">
        {step === 0 && (
          <label className="block text-[13px] font-semibold text-[#F4F1EA]/70">
            Arrival note
            <textarea value={draft.arrivalNote} onChange={(e) => update({ arrivalNote: e.target.value })} className="mt-2 h-28 w-full rounded-[14px] border border-[#C9A24B]/25 bg-[#1B222E] p-3 text-[16px] outline-none focus:border-[#C9A24B]" />
          </label>
        )}
        {step === 1 && (
          <div className="flex flex-col gap-3">
            <Labeled label="VIN" value={draft.vin} onChange={(vin) => update({ vin: vin.toUpperCase().slice(0, 17) })} mono />
            <Labeled label="Odometer" value={draft.odometer} onChange={(odometer) => update({ odometer: odometer.replace(/[^\d]/g, "").slice(0, 7) })} />
            <div className="flex flex-wrap gap-2">
              {["Empty", "1/4", "1/2", "3/4", "Full"].map((fuel) => (
                <button key={fuel} type="button" onClick={() => update({ fuel })} className={cn("rounded-full border px-3 py-2 text-[13px] font-semibold", draft.fuel === fuel ? "bg-gold border-transparent text-[#0A0C10]" : "border-[#C9A24B]/30")}>
                  {fuel}
                </button>
              ))}
            </div>
          </div>
        )}
        {step === 2 && (
          <ul className="flex flex-col gap-2">
            {draft.checklist.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 rounded-[14px] bg-[#141A24] px-3 py-3">
                <span className="text-[14px]">{item.label}</span>
                <span className="flex gap-1">
                  {[true, false].map((ok) => (
                    <button key={String(ok)} type="button" onClick={() => update({ checklist: draft.checklist.map((row) => row.id === item.id ? { ...row, ok } : row) })} className={cn("rounded-full px-3 py-1 text-[12px] font-semibold", item.ok === ok ? (ok ? "bg-[#34C759] text-[#0A0C10]" : "bg-[#E5484D]") : "border border-[#C9A24B]/30")}>
                      {ok ? "OK" : "No"}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
        {step === 3 && <DamageStep draft={draft} busy={busy} onPin={(x, y) => update({ pins: [...draft.pins, { id: crypto.randomUUID(), x, y, kind: "scratch", note: "" }] })} onPhoto={(file) => void addPhoto(file, PHOTO_LABELS[draft.photos.length] ?? "Other")} onPlace={() => capturePlace()} onLabel={(locationLabel) => update({ locationLabel, locationSource: draft.locationSource || "typed" })} />}
        {step === 4 && <SignatureStep user={user} requestId={requestId} phase={phase} name={draft.signerName} onName={(signerName) => update({ signerName })} />}
        {step === 5 && (
          <div className="rounded-[16px] bg-[#141A24] p-4 text-[14px] leading-relaxed text-[#F4F1EA]/75">
            <p>{draft.signerName || "Signer not named"} · {draft.photos.length} photos · {draft.pins.length} marks</p>
            <p className="mt-2">{draft.locationLabel || "Location not captured"} {draft.latitude && `· ${draft.latitude}, ${draft.longitude}`}</p>
            <p className="mt-2">Finishing signs the inspection and marks this {phase === "pickup" ? "picked up" : "delivered"}.</p>
          </div>
        )}
      </div>
      {error && <p className="mt-3 text-[13px] text-[#E5484D]">{error}</p>}
      <div className="mt-5 grid grid-cols-[0.7fr_1.3fr] gap-2">
        <button type="button" disabled={step === 0} onClick={() => setStep((n) => Math.max(0, n - 1))} className="h-14 rounded-full border border-[#C9A24B]/40 font-semibold text-[#E8C979] disabled:opacity-40">
          Back
        </button>
        {step < 5 ? (
          <GoldButton type="button" onClick={() => { void push(); setStep((n) => n + 1); }}>Continue</GoldButton>
        ) : (
          <GoldButton type="button" loading={busy} onClick={() => void finish()}>Sign and finish</GoldButton>
        )}
      </div>
    </div>
  );
}

function DamageStep({
  draft,
  busy,
  onPin,
  onPhoto,
  onPlace,
  onLabel,
}: {
  draft: InspectionDraft;
  busy: boolean;
  onPin: (x: number, y: number) => void;
  onPhoto: (file: File) => void;
  onPlace: () => void;
  onLabel: (value: string) => void;
}) {
  return (
    <div>
      <button
        type="button"
        aria-label="Add a damage mark"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          onPin(((event.clientX - rect.left) / rect.width) * 100, ((event.clientY - rect.top) / rect.height) * 100);
        }}
        className="relative h-64 w-full overflow-hidden rounded-[18px] border border-[#C9A24B]/40 bg-[#0F1A2B]"
      >
        <CarDiagram />
        {draft.pins.map((pin) => (
          <span key={pin.id} className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0A0C10] bg-[#E8C979]" style={{ left: `${pin.x}%`, top: `${pin.y}%` }} />
        ))}
      </button>
      <p className="mt-2 text-[12px] text-[#F4F1EA]/50">Tap the diagram to mark damage. {draft.pins.length} marks.</p>
      <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {draft.photos.map((photo) => (
          <span key={photo.id} className="grid h-16 w-16 shrink-0 place-items-center rounded-[12px] border border-[#C9A24B]/30 bg-[#141A24] text-center text-[10px] text-[#E8C979]">
            {photo.label}
          </span>
        ))}
        <label className="grid h-16 w-16 shrink-0 cursor-pointer place-items-center rounded-[12px] border border-dashed border-[#C9A24B]/50 text-[#E8C979]">
          <Camera className="size-5" />
          <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) onPhoto(file); e.target.value = ""; }} />
        </label>
      </div>
      <div className="mt-4 rounded-[14px] bg-[#141A24] p-3">
        <button type="button" onClick={onPlace} className="flex items-center gap-2 text-[14px] font-semibold text-[#E8C979]">
          <MapPin className="size-4" /> Capture location
        </button>
        <input value={draft.locationLabel} onChange={(e) => onLabel(e.target.value)} placeholder="Place, if location is off" className="mt-2 h-11 w-full rounded-[12px] border border-[#C9A24B]/20 bg-[#1B222E] px-3 text-[15px] outline-none" />
        <p className="mt-2 text-[12px] text-[#F4F1EA]/45">{new Date().toLocaleString()}</p>
      </div>
    </div>
  );
}

function SignatureStep({
  user,
  requestId,
  phase,
  name,
  onName,
}: {
  user: User;
  requestId: string;
  phase: "pickup" | "delivery";
  name: string;
  onName: (value: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [saved, setSaved] = useState(false);

  function point(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const x = ((event.clientX - rect.left) / rect.width) * event.currentTarget.width;
    const y = ((event.clientY - rect.top) / rect.height) * event.currentTarget.height;
    if (!drawing.current) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      drawing.current = true;
    } else {
      ctx.strokeStyle = "#E8C979";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.lineTo(x, y);
      ctx.stroke();
    }
  }

  async function save() {
    const blob = await new Promise<Blob | null>((resolve) => canvas.current?.toBlob(resolve, "image/png"));
    if (!blob) return;
    const body = new FormData();
    body.set("id", requestId);
    body.set("phase", phase);
    body.set("kind", "signature");
    body.set("file", new File([blob], "signature.png", { type: "image/png" }));
    await operatorFetch(user, "/api/driver/inspection", { method: "POST", body });
    setSaved(true);
  }

  return (
    <div>
      <Labeled label="Signer name" value={name} onChange={onName} />
      <div className="mt-3 overflow-hidden rounded-[16px] border border-[#C9A24B]/40 bg-[#0F1A2B]">
        <canvas
          ref={canvas}
          width={640}
          height={280}
          className="h-40 w-full touch-none"
          onPointerDown={point}
          onPointerMove={point}
          onPointerUp={() => { drawing.current = false; }}
          onPointerLeave={() => { drawing.current = false; }}
        />
      </div>
      <button type="button" onClick={() => void save()} className="mt-3 flex items-center gap-2 text-[14px] font-semibold text-[#E8C979]">
        {saved ? <Check className="size-4" /> : <PenLine className="size-4" />} {saved ? "Signature saved" : "Save signature"}
      </button>
    </div>
  );
}

function Labeled({ label, value, onChange, mono }: { label: string; value: string; onChange: (value: string) => void; mono?: boolean }) {
  return (
    <label className="block text-[13px] font-semibold text-[#F4F1EA]/70">
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} className={cn("mt-1.5 h-12 w-full rounded-[14px] border border-[#C9A24B]/25 bg-[#1B222E] px-3 text-[16px] outline-none focus:border-[#C9A24B]", mono && "font-mono")} />
    </label>
  );
}

function SyncChip({ state }: { state: Sync }) {
  const label = state === "synced" ? "Synced" : state === "device" ? "Saved on this device" : "Waiting to sync";
  return <span className={cn("rounded-full px-2 py-1 text-[10px] font-semibold", state === "waiting" ? "bg-[#E5484D]/15 text-[#E5484D]" : "bg-[#C9A24B]/15 text-[#E8C979]")}>{label}</span>;
}

function CarDiagram() {
  return (
    <svg viewBox="0 0 200 320" className="absolute inset-0 m-auto h-[90%] w-auto" aria-hidden>
      <rect x="48" y="28" width="104" height="264" rx="42" fill="none" stroke="#C9A24B" strokeWidth="3" />
      <rect x="62" y="58" width="76" height="48" rx="8" fill="none" stroke="#E8C979" strokeWidth="2" />
      <rect x="62" y="214" width="76" height="42" rx="8" fill="none" stroke="#E8C979" strokeWidth="2" />
      <path d="M70 120h60M70 200h60" stroke="#C7CCD3" strokeOpacity="0.4" />
    </svg>
  );
}

function readLocal(key: string): InspectionDraft | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as InspectionDraft) : null;
  } catch {
    return null;
  }
}

async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.72));
  return blob ?? file;
}
