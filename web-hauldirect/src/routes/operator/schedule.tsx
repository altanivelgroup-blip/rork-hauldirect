import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { Loader2, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";

import { Badge, GoldButton } from "@/components/hd/brand";
import { Field, TextInput } from "@/components/hd/fields";
import { ApiError, operatorFetch } from "@/components/hd/operator-shell";
import { OperatorWorkspace, OperatorGate, useOperatorLanguage } from "@/components/hd/operator-chrome";
import { getPublicConfig } from "@/lib/config.functions";
import { addDays } from "@/lib/haul";
import { localizedScheduleStatus } from "@/lib/operator-i18n";
import { seo } from "@/lib/seo";
import { formatPickupDate, isoDate } from "@/lib/transport-request";
import { cn } from "@/lib/utils";

type DayJob = {
  id: string;
  reference: string;
  vehicle: string;
  pickupPlace: string;
  deliveryPlace: string;
  windowLabel: string;
  driver: string;
  statusLabel: string;
  jobStatus: string;
};

type Day = {
  date: string;
  state: "open" | "limited" | "booked";
  confirmedCount: number;
  pendingCount: number;
  blocked: boolean;
  reason: string;
  jobs: DayJob[];
};

export const Route = createFileRoute("/operator/schedule")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Schedule · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: SchedulePage,
});

function SchedulePage() {
  const config = Route.useLoaderData();
  return (
    <OperatorGate firebase={config.firebase}>
      {(session) => <ScheduleDesk user={session.user} email={session.email} auth={session.auth} />}
    </OperatorGate>
  );
}

export function ScheduleDesk({ user, email, auth }: { user: User; email: string; auth: import("firebase/auth").Auth }) {
  const lang = useOperatorLanguage();
  const es = lang === "es";
  const today = isoDate(new Date());
  const from = today;
  const to = addDays(today, 41);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["operator-schedule", from],
    queryFn: () => operatorFetch<{ dailyCapacity: number; days: Day[] }>(user, `/api/operator/schedule?from=${from}&to=${to}`),
  });
  const [selected, setSelected] = useState(today);
  const [capacity, setCapacity] = useState("");
  const [creating, setCreating] = useState(false);
  const day = useMemo(() => query.data?.days.find((item) => item.date === selected) ?? query.data?.days[0], [query.data, selected]);

  async function saveCapacity() {
    const dailyCapacity = Number(capacity || query.data?.dailyCapacity);
    try {
      await operatorFetch(user, "/api/operator/schedule", { method: "POST", body: JSON.stringify({ action: "capacity", dailyCapacity }) });
      toast.success(es ? "Capacidad diaria guardada" : "Daily capacity saved");
      await query.refetch();
    } catch (error) {
      toast.error(es ? "No se pudo guardar la capacidad." : error instanceof Error ? error.message : "Couldn't save capacity");
    }
  }

  async function toggleBlock(date: string, blocked: boolean) {
    const reason = blocked ? window.prompt(es ? "¿Por qué se bloquea este día?" : "Why is this day blocked?", es ? "Taller cerrado" : "Shop closed") ?? "" : "";
    if (blocked && reason === null) return;
    try {
      await operatorFetch(user, "/api/operator/schedule", {
        method: "POST",
        body: JSON.stringify({ action: "block", date, blocked, reason }),
      });
      await query.refetch();
    } catch (error) {
      toast.error(es ? "No se pudo actualizar ese día." : error instanceof Error ? error.message : "Couldn't update that day");
    }
  }

  return (
    <OperatorWorkspace email={email} active="schedule" onSignOut={() => void import("firebase/auth").then(({ signOut }) => signOut(auth))}>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[12px] font-semibold tracking-[0.28em] text-hd-gold-hi">{es ? "DESPACHO" : "DISPATCH"}</p>
          <h1 className="mt-2 text-[32px] font-bold tracking-tight">{es ? "Agenda" : "Schedule"}</h1>
        </div>
        <div className="flex items-end gap-2">
          <label className="text-[12px] font-semibold text-[#F4F1EA]/60">
            {es ? "Cargas por día" : "Loads per day"}
            <input
              inputMode="numeric"
              value={capacity || String(query.data?.dailyCapacity ?? "")}
              onChange={(e) => setCapacity(e.target.value.replace(/\D/g, "").slice(0, 2))}
              className="mt-1 block h-11 w-24 rounded-full border border-hd-gold/30 bg-[#141A24] px-4 text-[16px] outline-none"
            />
          </label>
          <button type="button" onClick={() => void saveCapacity()} className="h-11 rounded-full border border-hd-gold/40 px-4 text-[14px] font-semibold text-hd-gold-hi">
            {es ? "Guardar" : "Save"}
          </button>
        </div>
      </div>
      <p className="mt-3 max-w-[62ch] text-[14px] text-[#F4F1EA]/55">
        {es ? "Las recogidas confirmadas ocupan un cupo, incluso antes de asignar un conductor. Las solicitudes quedan pendientes hasta que las confirmes." : "Confirmed pickups use a slot, even before a driver is assigned. Requests stay requested until you confirm them."}
      </p>
      {query.isPending ? (
        <Loader2 className="mt-10 size-6 animate-spin text-hd-gold" />
      ) : query.isError ? (
        <p className="mt-8 text-[#E5484D]">{es ? "No se pudo cargar la agenda." : query.error instanceof ApiError ? query.error.message : "Couldn't load the schedule."}</p>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {query.data.days.map((item) => (
              <button
                key={item.date}
                type="button"
                onClick={() => setSelected(item.date)}
                className={cn(
                  "rounded-[16px] border bg-[#141A24] p-3 text-left active:scale-[0.99]",
                  item.date === day?.date ? "border-hd-gold-hi" : "border-hd-gold/20",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[14px] font-semibold">{formatPickupDate(item.date, "short", lang)}</p>
                  <Badge tone={item.state === "booked" ? "danger" : item.state === "limited" ? "gold" : "success"}>
                    {item.state === "booked" ? (es ? "Completo" : "Booked") : item.state === "limited" ? (es ? "Limitado" : "Limited") : (es ? "Disponible" : "Open")}
                  </Badge>
                </div>
                <p className="mt-2 text-[13px] text-[#F4F1EA]/60">
                  {item.confirmedCount} {es ? "de" : "of"} {query.data.dailyCapacity} {es ? "confirmadas" : "confirmed"}
                  {item.pendingCount > 0 ? ` · ${item.pendingCount} ${es ? "solicitadas" : "requested"}` : ""}
                </p>
              </button>
            ))}
          </div>
          <aside className="rounded-[18px] border border-hd-gold/30 bg-[#0F1A2B] p-4 lg:sticky lg:top-4 lg:self-start">
            {day && (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[12px] font-semibold tracking-[0.2em] text-hd-gold-hi">{es ? "ESTE DÍA" : "THIS DAY"}</p>
                    <h2 className="mt-1 text-[22px] font-bold">{formatPickupDate(day.date, "long", lang)}</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleBlock(day.date, !day.blocked)}
                    className="rounded-full border border-hd-gold/40 px-3 py-1.5 text-[12px] font-semibold text-hd-gold-hi"
                  >
                    {day.blocked ? (es ? "Desbloquear" : "Unblock") : (es ? "Bloquear día" : "Block day")}
                  </button>
                </div>
                {day.reason && <p className="mt-2 text-[13px] text-[#F4F1EA]/55">{day.reason}</p>}
                <ul className="mt-4 flex flex-col gap-2">
                  {day.jobs.length === 0 && <li className="text-[14px] text-[#F4F1EA]/50">{es ? "No hay recogidas confirmadas." : "No confirmed pickups."}</li>}
                  {day.jobs.map((job) => (
                    <li key={job.id}>
                      <Link to="/operator/jobs/$id" params={{ id: job.id }} className="block rounded-[14px] bg-[#141A24] p-3">
                        <p className="font-mono text-[12px] text-hd-gold-hi">{job.reference}</p>
                        <p className="mt-1 font-semibold">{job.vehicle}</p>
                        <p className="text-[13px] text-[#F4F1EA]/60">
                          {job.pickupPlace} → {job.deliveryPlace}
                        </p>
                        <p className="mt-1 text-[12px] text-[#F4F1EA]/45">
                          {es ? localizedScheduleStatus(job.jobStatus) : job.statusLabel}
                          {job.driver ? ` · ${job.driver}` : (es ? " · Sin asignar" : " · Unassigned")}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => setCreating((open) => !open)} className="mt-4 flex items-center gap-2 text-[14px] font-semibold text-hd-gold-hi">
                  <Plus className="size-4" /> {es ? "Asignarme un trabajo" : "Assign a job to me"}
                </button>
                {creating && (
                  <NewJobForm
                    user={user}
                    date={day.date}
                    onDone={(id) => {
                      setCreating(false);
                      void client.invalidateQueries({ queryKey: ["operator-schedule"] });
                      window.location.assign(`/operator/jobs/${id}`);
                    }}
                  />
                )}
              </>
            )}
          </aside>
        </div>
      )}
    </OperatorWorkspace>
  );
}

function NewJobForm({ user, date, onDone }: { user: User; date: string; onDone: (id: string) => void }) {
  const es = useOperatorLanguage() === "es";
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    vehicleYear: String(new Date().getFullYear()),
    vehicleMake: "",
    vehicleModel: "",
    pickupZip: "",
    deliveryZip: "",
    contactName: "",
    contactPhone: "",
    pickupStreet: "",
    deliveryStreet: "",
  });
  function set(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const created = await operatorFetch<{ id: string; reference: string }>(user, "/api/operator/jobs", {
        method: "POST",
        body: JSON.stringify({ action: "create", ...form, pickupDate: date, equipment: "open" }),
      });
      toast.success(es ? `${created.reference} asignado a ti` : `${created.reference} assigned to you`);
      onDone(created.id);
    } catch (error) {
      toast.error(es ? "No se pudo crear ese trabajo." : error instanceof Error ? error.message : "Couldn't create that job");
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="mt-3 flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-2">
        <Field id="vehicleYear" label={es ? "Año" : "Year"}>
          <TextInput id="vehicleYear" value={form.vehicleYear} onChange={(e) => set("vehicleYear", e.target.value)} />
        </Field>
        <Field id="vehicleMake" label={es ? "Marca" : "Make"}>
          <TextInput id="vehicleMake" value={form.vehicleMake} onChange={(e) => set("vehicleMake", e.target.value)} />
        </Field>
        <Field id="vehicleModel" label={es ? "Modelo" : "Model"}>
          <TextInput id="vehicleModel" value={form.vehicleModel} onChange={(e) => set("vehicleModel", e.target.value)} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field id="pickupZip" label={es ? "Código postal de recogida" : "Pickup ZIP"}>
          <TextInput id="pickupZip" inputMode="numeric" maxLength={5} value={form.pickupZip} onChange={(e) => set("pickupZip", e.target.value)} />
        </Field>
        <Field id="deliveryZip" label={es ? "Código postal de entrega" : "Delivery ZIP"}>
          <TextInput id="deliveryZip" inputMode="numeric" maxLength={5} value={form.deliveryZip} onChange={(e) => set("deliveryZip", e.target.value)} />
        </Field>
      </div>
      <Field id="contactName" label={es ? "Contacto" : "Contact"}>
        <TextInput id="contactName" value={form.contactName} onChange={(e) => set("contactName", e.target.value)} />
      </Field>
      <Field id="pickupStreet" label={es ? "Calle de recogida" : "Pickup street"}>
        <TextInput id="pickupStreet" value={form.pickupStreet} onChange={(e) => set("pickupStreet", e.target.value)} />
      </Field>
      <Field id="deliveryStreet" label={es ? "Calle de entrega" : "Delivery street"}>
        <TextInput id="deliveryStreet" value={form.deliveryStreet} onChange={(e) => set("deliveryStreet", e.target.value)} />
      </Field>
      <GoldButton type="submit" loading={busy}>
        {es ? "Confirmar y asignarme" : "Confirm and assign to me"}
      </GoldButton>
    </form>
  );
}
