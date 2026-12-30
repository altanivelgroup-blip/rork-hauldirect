import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { CalendarClock, ClipboardCheck, Gauge, Loader2, Plus, RefreshCw, Wrench } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";

import { Badge, Card, GoldButton } from "@/components/hd/brand";
import { Field, SelectInput, TextInput } from "@/components/hd/fields";
import { operatorFetch } from "@/components/hd/operator-shell";
import { money } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";
import { DAYS_WARNING, MILEAGE_WARNING, localDate, serviceStatus } from "@/lib/maintenance";
import type { MaintenanceSchedule, MaintenanceSnapshot, MaintenanceStatus, MaintenanceUnit } from "@/lib/maintenance";

const endpoint = "/api/fleet/maintenance";
const actionClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-hd-gold/40 px-3 py-2 text-sm font-semibold text-hd-gold-hi hover:bg-hd-gold/10 disabled:opacity-50";
type W = (en: string, es: string) => string;
type Action = (body: Record<string, unknown>) => Promise<boolean>;
type FormMode = { kind: "odometer" } | { kind: "schedule"; schedule?: MaintenanceSchedule } | { kind: "service"; schedule?: MaintenanceSchedule };
const numberOrNull = (value: string): number | null => value === "" ? null : Number(value);
const mileage = (n: number) => n.toLocaleString("en-US") + " mi";
const textOrEmpty = (n: number | null | undefined) => n === null || n === undefined ? "" : String(n);

function Status({ status, w }: { status: MaintenanceStatus; w: W }) {
  const labels: Record<MaintenanceStatus, string> = {
    due: w("Due / overdue", "Vencido"),
    soon: w("Service soon", "Servicio próximo"),
    current: w("Current", "Al día"),
    unknown: w("Mileage needed", "Falta kilometraje"),
    archived: w("Archived", "Archivado"),
  };
  return <Badge tone={status === "due" ? "danger" : status === "current" ? "success" : status === "soon" ? "gold" : "silver"}>{labels[status]}</Badge>;
}
function Metric({ value, label, color }: { value: number | string; label: string; color?: string }) {
  return <Card className="rounded-xl border-hd-gold/25 p-4">
    <p className="text-xs font-semibold text-[#C7CCD3]">{label}</p>
    <p className="mt-2 text-2xl font-bold tabular-nums" style={{ color }}>{value}</p>
  </Card>;
}

export function MaintenanceWorkspace({ user, lang, onEquipment }: { user: User; lang: Lang; onEquipment: () => void }) {
  const w: W = (en, es) => lang === "es" ? es : en;
  const client = useQueryClient();
  const key = ["hauldirect-maintenance", user.uid];
  const query = useQuery({ queryKey: key, queryFn: () => operatorFetch<MaintenanceSnapshot>(user, endpoint, { cache: "no-store" }), retry: 1 });
  const [unitId, setUnitId] = useState("");
  const [form, setForm] = useState<FormMode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const data = query.data;
  const unit = data?.units.find(u => u.id === unitId) ?? data?.units[0];
  const today = localDate();
  const fleetSchedules = (data?.schedules ?? []).filter(s => s.active && data?.units.some(u => u.id === s.unitId));
  const statuses = fleetSchedules.map(s => serviceStatus(s, data?.units.find(u => u.id === s.unitId)?.odometerMiles ?? null, today));
  const selectedSchedules = (data?.schedules ?? []).filter(s => s.unitId === unit?.id && s.active);
  const records = (data?.records ?? []).filter(r => r.unitId === unit?.id);
  const costs = records.reduce((total, r) => total + (r.costCents ?? 0), 0);

  function open(next: FormMode) { setForm(next); setError(""); setNotice(""); }
  const act: Action = async body => {
    if (!unit || busy) return false;
    setBusy(true); setError(""); setNotice("");
    try {
      const updated = await operatorFetch<MaintenanceSnapshot>(user, endpoint, {
        method: "POST", cache: "no-store", body: JSON.stringify({ ...body, unitId: unit.id }),
      });
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, updated);
      setForm(null);
      setNotice(w("Saved to HaulDirect.", "Guardado en HaulDirect."));
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : w("Unable to save. Try again.", "No se pudo guardar."));
      void client.invalidateQueries({ queryKey: key });
      return false;
    } finally { setBusy(false); }
  };

  return <section className="mt-5 min-w-0">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="flex items-center gap-2 text-[28px] font-bold tracking-tight sm:text-[32px]"><Wrench className="size-7 text-hd-gold-hi"/>{w("Fleet Maintenance", "Mantenimiento de flota")}</h1>
        <p className="mt-1 text-sm text-[#C7CCD3]">{w("Service schedules, odometer readings and repair history.", "Servicios programados, odómetro e historial de reparaciones.")}</p>
      </div>
      <button type="button" className={actionClass} disabled={busy || query.isFetching} onClick={() => void query.refetch()}><RefreshCw className="size-4"/>{w("Refresh", "Actualizar")}</button>
    </header>
    {query.isPending ? <div className="grid min-h-[35vh] place-items-center" role="status"><Loader2 className="size-7 animate-spin text-hd-gold-hi"/></div> :
      query.isError && !data ? <Card className="mt-5"><p role="alert" className="text-[#FCA5A5]">{query.error.message}</p><button type="button" className={actionClass + " mt-4"} onClick={() => void query.refetch()}>{w("Retry", "Reintentar")}</button></Card> :
      !unit ? <Card className="mt-5 py-10 text-center">
        <Wrench className="mx-auto size-11 text-hd-gold-hi"/>
        <h2 className="mt-4 text-lg font-bold">{w("Add your first truck or trailer", "Agrega tu primer camión o remolque")}</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#C7CCD3]">{w("Maintenance is linked to your existing HaulDirect equipment. Register your equipment in Dispatch first.", "El mantenimiento se vincula con tu equipo. Regístralo primero en Despacho.")}</p>
        <GoldButton className="mt-5 w-auto" onClick={onEquipment}>{w("Open equipment in Dispatch", "Abrir equipo en Despacho")}</GoldButton>
      </Card> : <>
        <div className="mt-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Metric label={w("Equipment units", "Unidades")} value={data!.units.length}/>
          <Metric label={w("Due / overdue", "Vencidos")} value={statuses.filter(s => s === "due").length} color="#E5484D"/>
          <Metric label={w("Due soon", "Próximos")} value={statuses.filter(s => s === "soon").length} color="#E8C979"/>
          <Metric label={w("Mileage needed", "Falta kilometraje")} value={statuses.filter(s => s === "unknown").length}/>
        </div>
        <Card className="mt-4 rounded-xl">
          <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
            <Field id="maint-unit" label={w("Select equipment", "Selecciona equipo")}>
              <SelectInput id="maint-unit" value={unit.id} disabled={busy} onChange={e => {setUnitId(e.target.value); setForm(null); setError(""); setNotice("");}}>
                {data!.units.map(u => <option key={u.id} value={u.id}>{u.kind === "truck" ? w("Truck", "Camión") : w("Trailer", "Remolque")} #{u.unitNumber}{u.specs ? " · " + u.specs : ""}</option>)}
              </SelectInput>
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hd-gold/20 p-3">
              <div><p className="flex items-center gap-2 text-xs text-[#C7CCD3]"><Gauge className="size-4 text-hd-gold-hi"/>{w("Current odometer", "Odómetro actual")}</p>
                <p className="mt-1 text-xl font-bold">{unit.odometerMiles === null ? w("Not recorded", "Sin registrar") : mileage(unit.odometerMiles)}</p></div>
              <button type="button" className={actionClass} disabled={busy} onClick={() => open({kind:"odometer"})}>{w("Update", "Actualizar")}</button>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge tone={unit.status === "maintenance" ? "danger" : "success"}>{unit.status === "maintenance" ? w("Out of service in Dispatch", "Fuera de servicio en Despacho") : w("Available in Dispatch", "Disponible en Despacho")}</Badge>
            <span className="text-xs text-[#C7CCD3]">{w("Maintenance reminders do not automatically change dispatch availability.", "Los recordatorios no cambian automáticamente la disponibilidad de despacho.")}</span>
          </div>
        </Card>
        {error && <p role="alert" className="mt-4 rounded-lg border border-[#E5484D]/40 bg-[#E5484D]/10 p-3 text-sm text-[#FCA5A5]">{error}</p>}
        {notice && <p role="status" className="mt-4 text-sm font-semibold text-[#34C759]">{notice}</p>}
        {form && <Card key={unit.id + form.kind + ("schedule" in form ? form.schedule?.id ?? "" : "")} className="mt-4 rounded-xl">
          <div className="mb-4 flex items-center justify-between gap-2"><h2 className="text-lg font-bold">{form.kind === "odometer" ? w("Update odometer", "Actualizar odómetro") : form.kind === "schedule" ? w(form.schedule ? "Edit service schedule" : "Add service schedule", form.schedule ? "Editar servicio" : "Agregar servicio") : w("Record completed service", "Registrar servicio completado")}</h2>
            <button type="button" className={actionClass} disabled={busy} onClick={() => {setForm(null); setError("");}}>{w("Cancel", "Cancelar")}</button></div>
          {form.kind === "odometer" ? <OdometerForm unit={unit} busy={busy} act={act} w={w}/> :
            form.kind === "schedule" ? <ScheduleForm schedule={form.schedule} busy={busy} act={act} w={w}/> :
              <ServiceForm schedule={form.schedule} busy={busy} act={act} w={w}/>}
        </Card>}
        <div className="mt-6 grid items-start gap-4 xl:grid-cols-[1.1fr_0.9fr]">
          <Card className="rounded-xl">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-lg font-bold"><CalendarClock className="size-5 text-hd-gold-hi"/>{w("Preventive service", "Servicio preventivo")}</h2>
              <button type="button" className={actionClass} disabled={busy} onClick={() => open({kind:"schedule"})}><Plus className="size-4"/>{w("Add schedule", "Agregar programa")}</button></div>
            <p className="mt-2 text-xs text-[#C7CCD3]">{w("Reminder window:", "Avisos:")} {MILEAGE_WARNING} mi / {DAYS_WARNING} {w("days. Use manufacturer-recommended intervals for your equipment.", "días. Usa los intervalos recomendados por el fabricante.")}</p>
            {selectedSchedules.length === 0 ? <p className="mt-4 rounded-lg border border-dashed border-hd-gold/35 p-4 text-sm text-[#C7CCD3]">{w("No active schedules. Add oil, tires, brakes or another service with the interval you choose.", "No hay programas activos. Agrega aceite, neumáticos, frenos u otro servicio con tu intervalo.")}</p> :
              <ul className="mt-4 space-y-3">{selectedSchedules.map(s => <li key={s.id} className="rounded-lg border border-hd-gold/20 bg-[#0F141D] p-4">
                <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-semibold">{s.serviceName}</h3><Status status={serviceStatus(s, unit.odometerMiles, today)} w={w}/></div>
                <p className="mt-2 text-sm text-[#C7CCD3]">{w("Next due:", "Próximo:")} {[s.nextDueMiles === null ? "" : mileage(s.nextDueMiles), s.nextDueDate].filter(Boolean).join(" · ") || "—"}</p>
                <p className="mt-1 text-xs text-[#C7CCD3]">{w("Every", "Cada")} {[s.intervalMiles === null ? "" : mileage(s.intervalMiles), s.intervalDays === null ? "" : s.intervalDays + " " + w("days", "días")].filter(Boolean).join(" / ")} {s.lastServiceDate ? " · " + w("Last:", "Último:") + " " + s.lastServiceDate : ""}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className={actionClass} disabled={busy} onClick={() => open({kind:"service",schedule:s})}>{w("Log service", "Registrar servicio")}</button>
                  <button type="button" className={actionClass} disabled={busy} onClick={() => open({kind:"schedule",schedule:s})}>{w("Edit", "Editar")}</button>
                  <button type="button" className={actionClass} disabled={busy} onClick={() => { if (window.confirm(w("Archive this schedule? Its service history will be retained.", "¿Archivar el programa? Se conservará su historial."))) void act({action:"archiveSchedule",scheduleId:s.id}); }}>{w("Archive", "Archivar")}</button>
                </div>
              </li>)}</ul>}
          </Card>
          <Card className="rounded-xl">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-lg font-bold"><ClipboardCheck className="size-5 text-hd-gold-hi"/>{w("Service history", "Historial de servicio")}</h2>
              <button type="button" className={actionClass} disabled={busy} onClick={() => open({kind:"service"})}><Plus className="size-4"/>{w("Record repair", "Registrar reparación")}</button></div>
            <div className="mt-4 rounded-lg border border-hd-gold/20 bg-[#0F141D] p-3"><p className="text-xs text-[#C7CCD3]">{w("Recorded service expenses", "Gastos de servicio registrados")}{data!.historyLimited ? " (" + w("shown records", "registros visibles") + ")" : ""}</p><p className="mt-1 text-2xl font-bold tabular-nums text-hd-gold-hi">{money(costs,2)}</p></div>
            {data!.historyLimited && <p role="status" className="mt-2 text-xs text-[#E8C979]">{w("History display is limited to 1,000 records. Older entries remain stored.", "Se muestran hasta 1,000 registros. Se conservan los anteriores.")}</p>}
            {records.length === 0 ? <p className="mt-4 text-sm text-[#C7CCD3]">{w("No completed services recorded for this equipment.", "No hay servicios completados para este equipo.")}</p> :
            <ul className="mt-3 max-h-[600px] space-y-3 overflow-auto">{records.map(r => <li key={r.id} className="rounded-lg border border-hd-gold/20 bg-[#0F141D] p-3">
              <div className="flex items-start justify-between gap-2"><span className="font-semibold">{r.serviceName}</span><span className="shrink-0 font-semibold text-hd-gold-hi">{r.costCents === null ? "—" : money(r.costCents,2)}</span></div>
              <p className="mt-1 text-xs text-[#C7CCD3]">{r.serviceDate}{r.odometerMiles === null ? "" : " · " + mileage(r.odometerMiles)}{r.provider ? " · " + r.provider : ""}</p>
              {r.notes && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-[#C7CCD3]">{r.notes}</p>}
            </li>)}</ul>}
          </Card>
        </div>
      </>}
  </section>;
}

function OdometerForm({ unit, busy, act, w }: { unit: MaintenanceUnit; busy: boolean; act: Action; w: W }) {
  const [value, setValue] = useState(textOrEmpty(unit.odometerMiles));
  return <form onSubmit={e => {e.preventDefault(); void act({action:"setOdometer",odometerMiles:numberOrNull(value)});}} className="space-y-3">
    <Field id="maint-odo" label={w("Current mileage (mi)", "Millas actuales")}>
      <TextInput id="maint-odo" type="number" min={unit.odometerMiles ?? 0} max={20_000_000} step={1} required value={value} onChange={e => setValue(e.target.value)} disabled={busy}/>
    </Field>
    <GoldButton type="submit" loading={busy} className="h-11 w-auto">{w("Save odometer", "Guardar odómetro")}</GoldButton>
  </form>;
}

function ScheduleForm({ schedule, busy, act, w }: { schedule?: MaintenanceSchedule; busy: boolean; act: Action; w: W }) {
  const [scheduleId] = useState(() => schedule?.id ?? crypto.randomUUID());
  const [name, setName] = useState(schedule?.serviceName ?? "");
  const [intervalMiles, setIntervalMiles] = useState(textOrEmpty(schedule?.intervalMiles));
  const [intervalDays, setIntervalDays] = useState(textOrEmpty(schedule?.intervalDays));
  const [dueMiles, setDueMiles] = useState(textOrEmpty(schedule?.nextDueMiles));
  const [dueDate, setDueDate] = useState(schedule?.nextDueDate ?? "");
  function submit(e: FormEvent) { e.preventDefault(); void act({action:"saveSchedule",scheduleId,serviceName:name,intervalMiles:numberOrNull(intervalMiles),intervalDays:numberOrNull(intervalDays),nextDueMiles:numberOrNull(dueMiles),nextDueDate:dueDate}); }
  return <form onSubmit={submit} className="space-y-4">
    <Field id="maint-service-name" label={w("Service name", "Nombre del servicio")}><TextInput id="maint-service-name" maxLength={100} required value={name} onChange={e => setName(e.target.value)} disabled={busy} placeholder={w("Oil and filter change", "Cambio de aceite y filtro")}/></Field>
    <p className="text-sm text-[#C7CCD3]">{w("Set one or both intervals and the corresponding next due value. No maintenance interval is assumed.", "Configura uno o ambos intervalos y su próximo vencimiento. No se presupone ningún intervalo.")}</p>
    <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
      <Field id="maint-interval-mi" label={w("Repeat every (mi)", "Cada (millas)")}><TextInput id="maint-interval-mi" type="number" min={1} max={500000} step={1} required={dueMiles !== ""} value={intervalMiles} onChange={e => setIntervalMiles(e.target.value)}/></Field>
      <Field id="maint-next-mi" label={w("Next service at odometer (mi)", "Próximo odómetro (millas)")}><TextInput id="maint-next-mi" type="number" min={0} max={20_000_000} step={1} required={intervalMiles !== ""} value={dueMiles} onChange={e => setDueMiles(e.target.value)}/></Field>
      <Field id="maint-interval-days" label={w("Repeat every (days)", "Cada (días)")}><TextInput id="maint-interval-days" type="number" min={1} max={3650} step={1} required={dueDate !== ""} value={intervalDays} onChange={e => setIntervalDays(e.target.value)}/></Field>
      <Field id="maint-next-date" label={w("Next service date", "Próxima fecha")}><TextInput id="maint-next-date" type="date" required={intervalDays !== ""} value={dueDate} onChange={e => setDueDate(e.target.value)}/></Field>
    </fieldset>
    <GoldButton type="submit" loading={busy} disabled={!intervalMiles && !intervalDays} className="h-11 w-auto">{w("Save schedule", "Guardar programa")}</GoldButton>
  </form>;
}

function ServiceForm({ schedule, busy, act, w }: { schedule?: MaintenanceSchedule; busy: boolean; act: Action; w: W }) {
  const [recordId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(schedule?.serviceName ?? "");
  const [date, setDate] = useState(localDate());
  const [miles, setMiles] = useState("");
  const [cost, setCost] = useState("");
  const [provider, setProvider] = useState("");
  const [notes, setNotes] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    void act({action:"recordService",recordId,scheduleId:schedule?.id ?? "",serviceName:name,serviceDate:date,odometerMiles:numberOrNull(miles),costCents:cost === "" ? null : Math.round(Number(cost)*100),provider,notes});
  }
  return <form onSubmit={submit} className="space-y-4">
    {schedule ? <p className="font-semibold">{schedule.serviceName} · {w("Completing this service advances its next due date/mileage.", "Completar el servicio actualiza su próximo vencimiento.")}</p> :
      <Field id="maint-record-name" label={w("Service / repair", "Servicio / reparación")}><TextInput id="maint-record-name" required maxLength={100} value={name} onChange={e => setName(e.target.value)} disabled={busy}/></Field>}
    <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
      <Field id="maint-record-date" label={w("Completion date", "Fecha de finalización")}><TextInput id="maint-record-date" type="date" max={localDate()} required value={date} onChange={e => setDate(e.target.value)}/></Field>
      <Field id="maint-record-mi" label={w("Odometer at service (mi)", "Odómetro en el servicio (millas)")}><TextInput id="maint-record-mi" type="number" min={0} max={20_000_000} step={1} required={!!schedule && schedule.intervalMiles !== null} value={miles} onChange={e => setMiles(e.target.value)}/></Field>
      <Field id="maint-record-cost" label={w("Total cost (USD)", "Costo total (USD)")}><TextInput id="maint-record-cost" type="number" min={0} max={1_000_000} step="0.01" value={cost} onChange={e => setCost(e.target.value)}/></Field>
      <Field id="maint-record-provider" label={w("Service provider", "Proveedor del servicio")}><TextInput id="maint-record-provider" maxLength={120} value={provider} onChange={e => setProvider(e.target.value)}/></Field>
      <div className="sm:col-span-2"><Field id="maint-record-notes" label={w("Service notes", "Notas del servicio")}><textarea id="maint-record-notes" rows={3} maxLength={1500} value={notes} onChange={e => setNotes(e.target.value)} className="w-full rounded-lg border border-hd-gold/30 bg-[#1B222E] p-3 text-sm"/></Field></div>
    </fieldset>
    <GoldButton type="submit" loading={busy} className="h-11 w-auto">{w("Save completed service", "Guardar servicio completado")}</GoldButton>
  </form>;
}
