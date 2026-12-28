import type { User } from "firebase/auth";
import { Camera, Check, Loader2 } from "lucide-react";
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

export type T = (key: StringKey) => string;
export const translator = (lang: Lang): T => (key) => translate(lang, key);
export type Act = (body: Record<string, unknown>) => Promise<boolean>;

export function Drawer({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="right"
        aria-describedby={undefined}
        className="w-full overflow-y-auto border-l border-[#C9A24B]/30 bg-[#0F1A2B] p-5 text-[#F4F1EA] sm:max-w-lg"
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
}: {
  snapshot: FleetSnapshot;
  trucks: FleetUnit[];
  single: boolean;
  t: T;
  act: Act;
  onDone: () => void;
  lead?: Lead;
}) {
  const today = isoDate(new Date());
  const [v, setV] = useState<Values>({ pickupDate: today, deliveryDate: today, equipment: "wedge3", commodity: lead?.cargo ?? "" });
  const [contact, setContact] = useState(() =>
    contactValues(lead && { name: lead.contactName, email: lead.email, phone: lead.phone, lang: lead.lang, autoSend: false }),
  );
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
    if (vin.length !== 17) return;
    let live = true;
    void fetch(`/api/vin/${vin}`)
      .then(async (res) => (res.ok ? ((await res.json()) as { year: string; make: string; model: string }) : null))
      .then((result) => {
        if (!live || !result) return;
        setV((old) => ({ ...old, year: result.year, make: result.make, model: result.model }));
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
      <TextInput id={key} value={v[key] ?? ""} onChange={(e) => set(key, e.target.value)} {...extra} />
    </Field>
  );
  const place = (prefix: "origin" | "dest", label: string) => (
    <div className="grid grid-cols-[1fr_84px] gap-2">
      {input(`${prefix}City`, `${label} · ${t("city")}`)}
      {input(`${prefix}State`, t("state"), { maxLength: 2, autoCapitalize: "characters" })}
    </div>
  );
  const when = (prefix: "pickup" | "delivery") => (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1.4fr_1fr_1fr]">
      <div className="col-span-2 sm:col-span-1">{input(`${prefix}Date`, `${t(prefix)} · ${t("date")}`, { type: "date" })}</div>
      {input(`${prefix}Start`, t("from"), { type: "time" })}
      {input(`${prefix}End`, t("to"), { type: "time" })}
    </div>
  );

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {lead && (
        <p className="rounded-[14px] border border-[#C9A24B]/40 bg-[#141A24] px-4 py-3 text-[14px]">
          {t("directLead")}: {lead.pickup} → {lead.delivery}
        </p>
      )}
      {place("origin", t("origin"))}
      {place("dest", t("destination"))}
      {when("pickup")}
      {when("delivery")}
      <Field id="equipment" label={t("equipment")}>
        <SelectInput id="equipment" value={v.equipment} onChange={(e) => set("equipment", e.target.value)}>
          {EQUIPMENT.map((e) => (
            <option key={e} value={e}>
              {t(e)}
            </option>
          ))}
        </SelectInput>
      </Field>
      {input("vin", `${t("vin")} (${t("optional")})`, { maxLength: 17 })}
      {decoded === vin && vin ? <p className="-mt-2 text-[13px] font-semibold text-[#34C759]">NHTSA ✓</p> : null}
      <div className="grid grid-cols-3 gap-2">
        {input("year", t("year"), { inputMode: "numeric", maxLength: 4 })}
        {input("make", t("make"))}
        {input("model", t("model"))}
      </div>
      {input("commodity", `${t("commodity")} (${t("optional")})`)}
      <div className="grid grid-cols-3 gap-2">
        {input("rate", t("grossRate"), { type: "number", min: 0, step: "0.01", inputMode: "decimal" })}
        {input("loadedMiles", t("loadedMiles"), { type: "number", min: 0, inputMode: "numeric" })}
        {input("deadheadMiles", t("deadheadMiles"), { type: "number", min: 0, inputMode: "numeric" })}
      </div>
      <p className="rounded-[14px] border border-[#C9A24B]/40 bg-[#141A24] px-4 py-3 text-[15px] font-semibold" aria-live="polite">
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
      <GoldButton type="submit" loading={busy}>
        {t("save")}
      </GoldButton>
    </form>
  );
}

export function UnitForm({
  snapshot,
  kind: initial,
  t,
  act,
  onDone,
}: {
  snapshot: FleetSnapshot;
  kind: "truck" | "trailer";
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
      <Field id="kind" label={t("equipment")}>
        <SelectInput id="kind" value={v.kind} onChange={(e) => set("kind", e.target.value)}>
          <option value="truck">{t("truck")}</option>
          <option value="trailer">{t("trailer")}</option>
        </SelectInput>
      </Field>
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
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Couldn't read that image."))), "image/jpeg", 0.8),
  );
}

function PrivateImage({ user, loadId, fileKey, alt, className }: { user: User; loadId: string; fileKey: string; alt: string; className: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let made = "";
    let live = true;
    void (async () => {
      const res = await fetch(`/api/fleet/file?id=${loadId}&key=${encodeURIComponent(fileKey)}`, {
        headers: { authorization: `Bearer ${await user.getIdToken()}` },
      });
      if (!res.ok || !live) return;
      made = URL.createObjectURL(await res.blob());
      if (live) setUrl(made);
    })().catch((e: unknown) => console.warn("photo load failed", e));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [user, loadId, fileKey]);
  return url ? <img src={url} alt={alt} className={className} /> : <div className={`${className} animate-pulse bg-[#1B222E]`} />;
}

export function SignoffSection({
  user,
  load,
  phase,
  t,
  onSnapshot,
}: {
  user: User;
  load: FleetLoad;
  phase: Phase;
  t: T;
  onSnapshot: (next: FleetSnapshot) => void;
}) {
  const data = load[phase];
  const locked = phase === "delivery" && load.status !== "in_transit" && load.status !== "delivered";
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pad = useRef<HTMLCanvasElement>(null);
  const drawn = useRef(false);

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - rect.left) * e.currentTarget.width) / rect.width, ((e.clientY - rect.top) * e.currentTarget.height) / rect.height] as const;
  }
  function start(e: React.PointerEvent<HTMLCanvasElement>) {
    const ctx = e.currentTarget.getContext("2d");
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    ctx.strokeStyle = "#0A0C10";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(...point(e));
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const ctx = e.currentTarget.getContext("2d");
    ctx?.lineTo(...point(e));
    ctx?.stroke();
    drawn.current = true;
  }
  function clear() {
    pad.current?.getContext("2d")?.clearRect(0, 0, 600, 200);
    drawn.current = false;
  }

  async function upload(blob: Blob, kind: "photo" | "signature") {
    const form = new FormData();
    form.set("id", load.id);
    form.set("phase", phase);
    form.set("kind", kind);
    form.set("signerName", name);
    form.set("file", new File([blob], kind === "photo" ? "photo.jpg" : "signature.png", { type: blob.type }));
    onSnapshot(await operatorFetch<FleetSnapshot>(user, "/api/fleet/file", { method: "POST", body: form }));
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("retry"));
    } finally {
      setBusy(false);
    }
  }

  function sign() {
    const canvas = pad.current;
    if (!canvas || !drawn.current || name.trim().length < 2) {
      setError(t("needSignature"));
      return;
    }
    canvas.toBlob((blob) => blob && void run(() => upload(blob, "signature")), "image/png");
  }

  return (
    <section className="rounded-[18px] border border-[#C9A24B]/40 bg-[#141A24] p-4">
      <h3 className="text-[17px] font-semibold">{t(phase)}</h3>
      {locked ? (
        <p className="mt-2 text-[14px] text-[#F4F1EA]/55">{t("deliveryLocked")}</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {data.photos.map((p, i) => (
              <PrivateImage key={p.id} user={user} loadId={load.id} fileKey={p.key} alt={`${t(phase)} ${i + 1}`} className="aspect-square w-full rounded-[12px] object-cover" />
            ))}
            {!data.signedAt && data.photos.length < 12 && (
              <label className="grid aspect-square cursor-pointer place-items-center rounded-[12px] border border-dashed border-[#C9A24B]/60 text-center text-[12px] font-semibold text-[#E8C979]">
                {busy ? <Loader2 className="size-5 animate-spin" /> : <span><Camera className="mx-auto mb-1 size-5" />{t("addPhoto")}</span>}
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void run(async () => upload(await jpeg(file), "photo"));
                  }}
                />
              </label>
            )}
          </div>
          {data.signedAt ? (
            <div className="mt-3">
              <p className="flex items-center gap-1.5 text-[14px] font-semibold text-[#34C759]">
                <Check className="size-4" /> {t("signedBy")} {data.signerName} · {new Date(data.signedAt).toLocaleString()}
              </p>
              <PrivateImage user={user} loadId={load.id} fileKey={data.signatureKey} alt={t("signature")} className="mt-2 h-20 w-60 rounded-[10px] bg-[#F4F1EA] object-contain" />
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-2">
              <TextInput aria-label={t("signerName")} placeholder={t("signerName")} value={name} onChange={(e) => setName(e.target.value)} />
              <canvas
                ref={pad}
                width={600}
                height={200}
                aria-label={t("signature")}
                onPointerDown={start}
                onPointerMove={move}
                className="h-28 w-full touch-none rounded-[14px] bg-[#F4F1EA]"
              />
              <div className="flex gap-2">
                <button type="button" onClick={clear} className="rounded-full border border-[#C9A24B]/30 px-4 text-[14px] font-semibold">
                  {t("clear")}
                </button>
                <GoldButton type="button" loading={busy} onClick={sign} className="h-12">
                  {t("sign")}
                </GoldButton>
              </div>
            </div>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[13px] font-medium text-[#E5484D]">
          {error}
        </p>
      )}
    </section>
  );
}
