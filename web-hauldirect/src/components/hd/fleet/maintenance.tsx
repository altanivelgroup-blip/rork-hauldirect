import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { CalendarClock, CheckCircle2, ClipboardCheck, Clock, FileText, Gauge, ImagePlus, Info, Loader2, Plus, RefreshCw, Settings2, Sparkles, Truck, Wrench } from "lucide-react";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { Badge, Card, GoldButton } from "@/components/hd/brand";
import { Field, SelectInput, TextInput } from "@/components/hd/fields";
import { operatorFetch } from "@/components/hd/operator-shell";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { money } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";
import { equipmentEvents, localDate, serviceBudget, summarizeEquipment } from "@/lib/maintenance";
import type { MaintenanceEvent, MaintenanceEvidence, MaintenancePriority, MaintenanceSchedule, MaintenanceSnapshot, MaintenanceStatus, MaintenanceUnit } from "@/lib/maintenance";
import { cn } from "@/lib/utils";

const endpoint = "/api/fleet/maintenance";
const actionClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-hd-gold/40 px-3 py-2 text-sm font-semibold text-hd-gold-hi hover:bg-hd-gold/10 disabled:opacity-50";
const intel = "text-hd-gold-hi";
const slab = "rounded-[18px] border border-hd-gold/25 bg-[#17181b] p-4 sm:p-5";
const subslab = "rounded-xl border border-hd-gold/20 bg-[#111214] p-3";
type W = (en: string, es: string) => string;
type Action = (body: Record<string, unknown>) => Promise<boolean>;
type FormMode = {kind:"register";equipmentKind:"truck"|"trailer"} | {kind:"profile"|"odometer";unitId:string} | {kind:"schedule"|"service";unitId:string;schedule?:MaintenanceSchedule};
type Filter = "all"|"urgent"|"healthy"|"unknown";
const numberOrNull = (value: string): number | null => value.trim() === "" ? null : Number(value);
const costOrNull = (value: string): number | null => value.trim() === "" ? null : Math.round(Number(value)*100);
const mileage = (n: number) => n.toLocaleString("en-US") + " mi";
const textOrEmpty = (n: number | null | undefined) => n === null || n === undefined ? "" : String(n);
const unitName = (u:MaintenanceUnit,w:W)=> (u.kind==="truck"?w("Truck","Camión"):w("Trailer","Remolque"))+" #"+u.unitNumber;
const unitLabel = (u:MaintenanceUnit)=>[u.year,u.make,u.model].filter(Boolean).join(" ")||u.specs||"—";
const colorOf=(status:MaintenanceStatus)=>status==="due"?"#f87171":status==="soon"?"#fbbf24":status==="current"?"#34d399":"#a3a3a3";
function statusLabel(status:MaintenanceStatus,w:W) {
  return status==="due"?w("Due / overdue","Vencido"):status==="soon"?w("Watch","Atención"):status==="current"?w("Current","Al día"):status==="unknown"?w("Data needed","Faltan datos"):w("Archived","Archivado");
}
function Pill({children,color}:{children:ReactNode;color:string}) {
  return <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide" style={{color,borderColor:color+"55",backgroundColor:color+"15"}}><span className="size-1.5 rounded-full" style={{backgroundColor:color}}/>{children}</span>;
}
function Status({status,w}:{status:MaintenanceStatus;w:W}) { return <Pill color={colorOf(status)}>{statusLabel(status,w)}</Pill>; }
function progressLabel(e:MaintenanceEvent,w:W) {
  const list:string[]=[];
  if(e.daysRemaining!==null)list.push(e.daysRemaining<0?w("Overdue by ","Vencido hace ")+Math.abs(e.daysRemaining)+" "+w("days","días"):e.daysRemaining===0?w("Due today","Vence hoy"):e.daysRemaining+" "+w("days left","días restantes"));
  if(e.milesRemaining!==null)list.push(e.milesRemaining<0?w("Overdue by ","Vencido por ")+mileage(Math.abs(e.milesRemaining)):e.milesRemaining===0?w("Mileage due","Odómetro vencido"):mileage(e.milesRemaining)+" "+w("left","restantes"));
  if(e.schedule.nextDueMiles!==null&&e.unit.odometerMiles===null)list.push(w("Odometer needed","Falta odómetro"));
  return list.join(" · ");
}
function dueText(e:MaintenanceEvent,w:W) {
  return [e.schedule.nextDueDate? w("Due ","Vence ")+e.schedule.nextDueDate:"",e.schedule.nextDueMiles===null?"":mileage(e.schedule.nextDueMiles)].filter(Boolean).join(" · ")||"—";
}
function Bar({value,color="#34d399",label}:{value:number|null;color?:string;label:string}) {
  return <div><div className="mb-1 flex justify-between gap-2 text-xs font-bold uppercase tracking-wide"><span>{label}</span><span style={{color}}>{value===null?"—":Math.round(value*100)+"%"}</span></div><div className="h-2 overflow-hidden rounded-full bg-[#303033]"><div className="h-full rounded-full" style={{width:value===null?"0%":Math.max(0,Math.min(100,value*100))+"%",backgroundColor:color}}/></div></div>;
}
function ReadinessRing({score,w}:{score:number|null;w:W}) {
  const color=score===null?"#737373":score>=90?"#34d399":score>=65?"#fbbf24":score>=40?"#fb923c":"#f87171";
  return <div className="grid size-28 shrink-0 place-items-center rounded-full p-[7px]" style={{background:score===null?"#323236":"conic-gradient("+color+" "+score+"%, #303033 0)"}}>
    <div className="grid size-full place-content-center rounded-full bg-[#111214] text-center"><p className="text-3xl font-black tracking-tight">{score===null?"—":score}</p><p className="text-[9px] font-black uppercase tracking-wide text-[#C7CCD3]/85">{w("Readiness","Preparación")}</p></div>
  </div>;
}
function Readiness({data,events,w}:{data:MaintenanceSnapshot;events:MaintenanceEvent[];w:W}) {
  const fleet=summarizeEquipment(data.units,events);
  const truck=summarizeEquipment(data.units.filter(u=>u.kind==="truck"),events);
  const trailer=summarizeEquipment(data.units.filter(u=>u.kind==="trailer"),events);
  const next=events[0];
  const heading=!data.units.length?w("Set up your equipment","Configura tu equipo"):fleet.outOfService||fleet.counts.due?w("Action required","Acción necesaria"):fleet.score===null?w("Maintenance setup incomplete","Mantenimiento incompleto"):fleet.counts.soon?w("Service coming up","Servicio próximo"):w("Recorded schedules current","Programas registrados al día");
  return <div className={slab}>
    <p className={"flex items-center gap-2 text-xs font-black uppercase tracking-[.14em] "+intel}><Sparkles className="size-4"/>{w("Equipment Intelligence Center","Centro de inteligencia de equipos")}</p>
    <div className="mt-4 flex flex-wrap items-center gap-5"><ReadinessRing score={fleet.score} w={w}/><div className="min-w-0 flex-1"><h2 className="text-2xl font-extrabold tracking-tight">{heading}</h2><p className="mt-1 text-sm text-[#C7CCD3]/85">{w("Service schedules and equipment records synced with your HaulDirect fleet.","Programas y registros de equipo sincronizados con tu flota HaulDirect.")}</p><div className="mt-3 flex flex-wrap gap-2"><Pill color="#34d399">{fleet.counts.current} {w("current","al día")}</Pill><Pill color="#fbbf24">{fleet.counts.soon} {w("watch","atención")}</Pill>{fleet.counts.due>0&&<Pill color="#f87171">{fleet.counts.due} {w("due","vencidos")}</Pill>}{fleet.counts.unknown>0&&<Pill color="#a3a3a3">{fleet.counts.unknown} {w("data needed","faltan datos")}</Pill>}</div></div></div>
    <div className="mt-5"><Bar value={fleet.score===null?null:fleet.score/100} label={w("Recorded service readiness","Preparación registrada")} color={fleet.counts.due?"#f87171":"#34d399"}/><div className="mt-4 grid grid-cols-2 gap-4"><Bar value={truck.score===null?null:truck.score/100} label={w("Truck","Camión")} color="var(--hd-gold)"/><Bar value={trailer.score===null?null:trailer.score/100} label={w("Trailer","Remolque")} color="var(--hd-gold)"/></div></div>
    <p className="mt-3 text-xs text-[#C7CCD3]/85">{fleet.assessed} / {fleet.total} {w("units have assessable service schedules. Readiness reflects recorded reminders, not a safety or compliance certification.","unidades tienen programas evaluables. La preparación refleja avisos registrados, no una certificación.")}</p>
    <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-hd-gold/30 bg-hd-gold/8 p-3"><Clock className={"size-5 shrink-0 "+intel}/><div className="min-w-0 flex-1"><p className="text-[10px] font-black uppercase tracking-wider text-[#C7CCD3]/85">{w("Next required service","Próximo servicio requerido")}</p><p className="mt-0.5 font-bold">{next?next.schedule.serviceName+" · "+unitName(next.unit,w):w("No service schedule recorded","Sin programa de servicio registrado")}</p>{next&&<p className="mt-1 text-xs text-[#C7CCD3]/85">{dueText(next,w)} · {progressLabel(next,w)}</p>}</div>{next&&<Status status={next.status} w={w}/>}</div>
  </div>;
}

export function MaintenanceWorkspace({ user, lang }: { user: User; lang: Lang }) {
  const w:W=(en,es)=>lang==="es"?es:en;
  const client=useQueryClient(), key=["hauldirect-maintenance",user.uid];
  const query=useQuery({queryKey:key,queryFn:()=>operatorFetch<MaintenanceSnapshot>(user,endpoint,{cache:"no-store"}),retry:1,refetchInterval:60000});
  const [filter,setFilter]=useState<Filter>("all"),[unitFilter,setUnitFilter]=useState(""),[form,setForm]=useState<FormMode|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const data=query.data,today=localDate();
  const events=data?equipmentEvents(data,today):[];
  const validUnitFilter=data?.units.some(u=>u.id===unitFilter)?unitFilter:"";
  const scoped=validUnitFilter?events.filter(e=>e.unit.id===validUnitFilter):events;
  const records=(data?.records??[]).filter(r=>!validUnitFilter||r.unitId===validUnitFilter);
  const visible=scoped.filter(e=>filter==="all"||filter==="urgent"&&(e.status==="due"||e.status==="soon")||filter==="healthy"&&e.status==="current"||filter==="unknown"&&e.status==="unknown");
  const units=data?.units??[];
  const editingUnit=form&&"unitId" in form?units.find(u=>u.id===form.unitId):undefined;
  const activeUnit=units.find(u=>u.id===validUnitFilter)??units[0];
  const evidence=data?.evidence??[];
  const budget=serviceBudget(records,scoped,today);
  const health=summarizeEquipment(validUnitFilter?units.filter(u=>u.id===validUnitFilter):units,scoped);
  function open(value:FormMode){setError("");setNotice("");setForm(value);}
  async function apply(updated:MaintenanceSnapshot) {
    await client.cancelQueries({queryKey:key});
    client.setQueryData(key,updated);
  }
  const act:Action=async body=>{
    if(busy)return false;
    const unitId=typeof body.unitId==="string"?body.unitId:form&&"unitId" in form?form.unitId:activeUnit?.id;
    if(!unitId){setError(w("Choose equipment first.","Selecciona el equipo primero."));return false;}
    setBusy(true);setError("");setNotice("");
    try {
      const updated=await operatorFetch<MaintenanceSnapshot>(user,endpoint,{method:"POST",cache:"no-store",body:JSON.stringify({...body,unitId})});
      await apply(updated);
      if(body.action==="registerEquipment"){await client.invalidateQueries({queryKey:["fleet",user.uid]});setUnitFilter(unitId);}
      setForm(null);setNotice(w("Saved to HaulDirect.","Guardado en HaulDirect."));return true;
    }catch(e){setError(e instanceof Error?e.message:w("Unable to save.","No se pudo guardar."));void client.invalidateQueries({queryKey:key});return false;}
    finally{setBusy(false);}
  };
  async function changeAvailability(unit:MaintenanceUnit) {
    if(busy)return;
    const next=unit.status==="maintenance"?"available":"maintenance";
    if(!window.confirm(next==="maintenance"?w("Mark this unit out of service in Dispatch?","¿Marcar la unidad fuera de servicio en Despacho?"):w("Make this unit available in Dispatch? This changes dispatch availability only; it does not certify roadworthiness.","¿Habilitar esta unidad en Despacho? No certifica su seguridad.")))return;
    setBusy(true);setError("");setNotice("");
    try{await operatorFetch(user,"/api/fleet",{method:"POST",body:JSON.stringify({action:"unitStatus",id:unit.id,status:next})});await client.invalidateQueries({queryKey:["fleet",user.uid]});await client.invalidateQueries({queryKey:key});setNotice(w("Dispatch availability updated.","Disponibilidad actualizada."));}
    catch(e){setError(e instanceof Error?e.message:w("Could not update availability.","No se pudo actualizar."));}finally{setBusy(false);}
  }
  async function upload(target:"schedule"|"record",targetId:string,unitId:string,file:File) {
    if(busy)return;
    if(file.size>4_000_000){setError(w("Choose a file under 4 MB.","Selecciona un archivo de menos de 4 MB."));return;}
    setBusy(true);setError("");setNotice("");
    const body=new FormData();body.set("target",target);body.set("targetId",targetId);body.set("unitId",unitId);body.set("file",file);
    try{const updated=await operatorFetch<MaintenanceSnapshot>(user,endpoint,{method:"POST",body,cache:"no-store"});await apply(updated);setNotice(w("Service evidence saved.","Evidencia guardada."));}
    catch(e){setError(e instanceof Error?e.message:w("Evidence upload failed.","Error al subir evidencia."));}finally{setBusy(false);}
  }
  async function download(item:MaintenanceEvidence) {
    setError("");
    try{
      const token=await user.getIdToken(),response=await fetch(endpoint+"?evidenceId="+encodeURIComponent(item.id),{headers:{authorization:"Bearer "+token},cache:"no-store"});
      if(!response.ok)throw new Error(w("Could not download the file.","No se pudo descargar el archivo."));
      const url=URL.createObjectURL(await response.blob()),a=document.createElement("a");a.href=url;a.download=item.name||"service-evidence";document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){setError(e instanceof Error?e.message:w("Download failed.","Error de descarga."));}
  }
  function attachments(target:"schedule"|"record",targetId:string,unitId:string) {
    return <Attachments items={evidence.filter(e=>e.target===target&&e.targetId===targetId&&e.unitId===unitId)} busy={busy} w={w} onUpload={file=>void upload(target,targetId,unitId,file)} onDownload={item=>void download(item)}/>;
  }
  const formTitle=form?.kind==="register"?w("Register equipment","Registrar equipo"):form?.kind==="profile"?w("Equipment profile","Perfil del equipo"):form?.kind==="odometer"?w("Update odometer","Actualizar odómetro"):form?.kind==="schedule"?w(form.schedule?"Edit maintenance schedule":"Create maintenance schedule",form.schedule?"Editar programa":"Crear programa"):w("Record completed service","Registrar servicio completado");
  return <section className="mt-5 min-w-0">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="flex items-center gap-2 text-[28px] font-bold tracking-tight sm:text-[32px]"><Wrench className="size-7 text-hd-gold-hi"/>{w("Maintenance Center","Centro de mantenimiento")}</h1><p className="mt-1 text-sm text-[#C7CCD3]">{w("Truck & trailer health, preventive service and costs.","Estado de camiones y remolques, servicios y costos.")}</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" className={actionClass} disabled={busy||query.isFetching} onClick={()=>void query.refetch()}><RefreshCw className="size-4"/>{w("Refresh","Actualizar")}</button><GoldButton className="h-11 w-auto text-sm" disabled={busy||!data} onClick={()=>open({kind:"register",equipmentKind:"truck"})}><Plus className="size-4"/>{w("Add equipment","Agregar equipo")}</GoldButton></div>
    </header>
    {query.isPending?<div className="grid min-h-[35vh] place-items-center" role="status"><Loader2 className="size-7 animate-spin text-hd-gold-hi"/></div>:query.isError&&!data?<Card className="mt-5"><p role="alert" className="text-red-300">{query.error.message}</p><button type="button" className={actionClass+" mt-4"} onClick={()=>void query.refetch()}>{w("Retry","Reintentar")}</button></Card>:data&&<>
      <div className="mt-5"><Readiness data={data} events={events} w={w}/></div>
      {query.isError&&<p role="alert" className="mt-3 rounded-lg border border-red-500/30 p-3 text-sm text-red-300">{w("Refresh failed. Showing last loaded maintenance records.","Error al actualizar. Se muestran los últimos registros.")}</p>}
      {error&&!form&&<p role="alert" className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      {notice&&<p role="status" className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">{notice}</p>}
      <div className="mt-4 grid gap-3 xl:grid-cols-2">
        {(["truck","trailer"] as const).map(kind=><div key={kind} className="flex flex-col gap-3">
          {units.filter(u=>u.kind===kind).length?units.filter(u=>u.kind===kind).map(u=><EquipmentCard key={u.id} unit={u} events={events.filter(e=>e.unit.id===u.id)} selected={validUnitFilter===u.id} w={w} busy={busy}
            onSelect={()=>{setUnitFilter(validUnitFilter===u.id?"":u.id);setFilter("all");}} onProfile={()=>open({kind:"profile",unitId:u.id})} onOdometer={()=>open({kind:"odometer",unitId:u.id})} onSchedule={()=>open({kind:"schedule",unitId:u.id})} onAvailability={()=>void changeAvailability(u)}/>):<div className={slab}><div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-xl border border-hd-gold/25 bg-hd-gold/10 text-hd-gold-hi"><Truck className="size-6"/></span><div><h2 className="font-bold">{kind==="truck"?w("Truck","Camión"):w("Trailer","Remolque")}</h2><p className="text-xs text-[#C7CCD3]/85">{w("No profile saved","Sin perfil")}</p></div></div><p className="mt-4 text-sm text-[#C7CCD3]/85">{w("Register equipment directly here to begin service tracking.","Registra equipos aquí para seguir servicios.")}</p><button className={actionClass+" mt-4"} type="button" disabled={busy} onClick={()=>open({kind:"register",equipmentKind:kind})}><Plus className="size-4"/>{kind==="truck"?w("Add truck","Agregar camión"):w("Add trailer","Agregar remolque")}</button></div>}
        </div>)}
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3"><div><h2 className="border-l-2 border-hd-gold pl-3 text-lg font-extrabold">{w("Upcoming Equipment Events","Próximos eventos de equipo")}</h2><p className="mt-1 text-xs text-[#C7CCD3]/85">{validUnitFilter&&activeUnit?unitName(activeUnit,w):w("All fleet equipment","Todos los equipos")}</p></div><div className="flex flex-wrap gap-2">{validUnitFilter&&<button type="button" className={actionClass} onClick={()=>{setUnitFilter("");setFilter("all");}}>{w("All units","Todas las unidades")}</button>}<button type="button" disabled={busy||!activeUnit} className={actionClass} onClick={()=>activeUnit&&open({kind:"schedule",unitId:activeUnit.id})}><Plus className="size-4"/>{w("Add service schedule","Agregar programa")}</button></div></div>
      <div className="mt-3 flex flex-wrap gap-2">{(["all","urgent","healthy","unknown"] as const).map(f=>{const count=f==="all"?scoped.length:f==="urgent"?health.counts.soon+health.counts.due:f==="healthy"?health.counts.current:health.counts.unknown;const label=f==="all"?w("All","Todos"):f==="urgent"?w("Urgent","Urgentes"):f==="healthy"?w("Current","Al día"):w("Needs data","Faltan datos");return <button key={f} type="button" aria-pressed={filter===f} onClick={()=>setFilter(f)} className={cn("rounded-full border px-3.5 py-2 text-xs font-bold uppercase tracking-wide",filter===f?"border-hd-gold/70 bg-hd-gold/10 text-hd-gold-hi":"border-[#38383b] text-[#C7CCD3]/85")}>{label} · {count}</button>;})}</div>
      <div className="mt-4 grid items-start gap-4 2xl:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
        <div className="space-y-3">
          {visible.length?visible.map(event=><div key={event.schedule.id} className={slab}>
            <div className="flex items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl border" style={{borderColor:colorOf(event.status)+"55",backgroundColor:colorOf(event.status)+"15",color:colorOf(event.status)}}><Wrench className="size-5"/></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-start justify-between gap-2"><h3 className="text-base font-extrabold">{event.schedule.serviceName}</h3><Status status={event.status} w={w}/></div><p className="mt-0.5 text-xs text-[#C7CCD3]/85">{unitName(event.unit,w)} · {unitLabel(event.unit)}</p><div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-semibold text-[#C7CCD3]/85"><CalendarClock className="size-4"/>{dueText(event,w)}{event.schedule.estimatedCostCents!=null&&<span>· {w("Est.","Est.")} {money(event.schedule.estimatedCostCents,2)}</span>}<Badge tone={event.schedule.priority==="critical"?"danger":event.schedule.priority==="high"?"gold":"silver"}>{event.schedule.priority==="critical"?w("Critical priority","Prioridad crítica"):event.schedule.priority==="high"?w("High priority","Prioridad alta"):w("Normal priority","Prioridad normal")}</Badge></div></div></div>
            <p className="mt-3 text-xs font-bold" style={{color:colorOf(event.status)}}>{progressLabel(event,w)||w("Due information not recorded","Sin vencimiento registrado")}</p>
            {event.progress!==null&&<div className="mt-3"><Bar value={event.progress} color={colorOf(event.status)} label={w("Service interval used","Intervalo utilizado")}/></div>}
            {event.schedule.notes&&<p className="mt-3 whitespace-pre-wrap break-words text-sm text-[#C7CCD3]/85">{event.schedule.notes}</p>}
            <div className="mt-4 flex flex-wrap gap-2"><button type="button" className={actionClass} disabled={busy} onClick={()=>open({kind:"schedule",unitId:event.unit.id,schedule:event.schedule})}><Settings2 className="size-4"/>{w("Edit schedule","Editar programa")}</button><button type="button" className={actionClass} disabled={busy} onClick={()=>open({kind:"service",unitId:event.unit.id,schedule:event.schedule})}><CheckCircle2 className="size-4"/>{w("Log completed service","Registrar servicio")}</button><button type="button" className={actionClass} disabled={busy} onClick={()=>{if(window.confirm(w("Archive this schedule? Service records and evidence are retained.","¿Archivar este programa? Se conservan registros y evidencia.")))void act({action:"archiveSchedule",unitId:event.unit.id,scheduleId:event.schedule.id});}}>{w("Archive","Archivar")}</button></div>
            {attachments("schedule",event.schedule.id,event.unit.id)}
          </div>):<div className={slab+" py-9 text-center"}><Wrench className="mx-auto size-9 text-hd-gold-hi"/><h3 className="mt-4 font-bold">{scoped.length?w("No matching service events","Sin eventos coincidentes"):w("Create your first maintenance schedule","Crea tu primer programa de mantenimiento")}</h3><p className="mt-2 text-sm text-[#C7CCD3]/85">{units.length?w("Schedule oil service, tires, brakes, inspections or renewals with your own due dates and intervals.","Programa aceite, frenos, neumáticos, inspecciones o renovaciones.") :w("Add a truck or trailer using the equipment cards above.","Agrega un camión o remolque arriba.")}</p>{activeUnit&&<button type="button" onClick={()=>open({kind:"schedule",unitId:activeUnit.id})} className={actionClass+" mt-4"} disabled={busy}><Plus className="size-4"/>{w("Create schedule","Crear programa")}</button>}</div>}
        </div>
        <div className="space-y-3">
          <div className={slab}><h3 className="font-extrabold">{w("Equipment Health Indicators","Indicadores de estado")}</h3><div className="mt-3 flex flex-wrap gap-2"><Pill color="#34d399">{health.counts.current} {w("current","al día")}</Pill><Pill color="#fbbf24">{health.counts.soon} {w("watch","atención")}</Pill><Pill color="#f87171">{health.counts.due} {w("due","vencidos")}</Pill><Pill color="#a3a3a3">{health.counts.unknown} {w("unknown","sin datos")}</Pill></div><p className="mt-3 text-xs text-[#C7CCD3]/85">{health.outOfService} {w("units marked out of service in Dispatch.","unidades fuera de servicio en Despacho.")}</p></div>
          <div className={slab}><h3 className={"flex items-center gap-2 text-xs font-black uppercase tracking-[.12em] "+intel}><Sparkles className="size-4"/>{w("HaulDirect Equipment Intelligence","Inteligencia de equipos HaulDirect")}</h3><ul className="mt-3 space-y-2 text-sm text-[#E1E1E3]">
            {scoped[0]&&<li className="flex gap-2"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-hd-gold"/>{w("Next service: ","Próximo servicio: ")}{scoped[0].schedule.serviceName} · {unitName(scoped[0].unit,w)} · {progressLabel(scoped[0],w)||dueText(scoped[0],w)}</li>}
            {health.counts.due>0&&<li className="flex gap-2"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-red-400"/>{health.counts.due} {w("recorded service reminders are due or overdue.","servicios registrados están vencidos.")}</li>}
            {health.counts.soon>0&&<li className="flex gap-2"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-amber-400"/>{health.counts.soon} {w("service reminders need attention.","servicios requieren atención.")}</li>}
            {health.assessed<health.total&&<li className="flex gap-2"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-neutral-400"/>{health.total-health.assessed} {w("units need service schedules or odometer information.","unidades necesitan programas u odómetro.")}</li>}
            {!units.length&&<li>{w("Register equipment to start tracking maintenance.","Registra equipos para comenzar.")}</li>}
            {health.total>0&&health.assessed===health.total&&!health.counts.due&&!health.counts.soon&&<li className="flex gap-2"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-emerald-400"/>{w("All assessable recorded reminders are current.","Todos los avisos evaluables están al día.")}</li>}
            {units.filter(u=>u.kind==="truck"&&(!validUnitFilter||u.id===validUnitFilter)).map(u=>u.mpgLoaded!=null?<li key={u.id}>{unitName(u,w)} · {w("Loaded MPG baseline","Consumo con carga")}: {u.mpgLoaded} MPG</li>:null)}
          </ul><p className="mt-4 flex items-start gap-2 border-t border-hd-gold/25 pt-3 text-xs text-[#C7CCD3]/85"><Info className="size-4 shrink-0"/>{w("Guidance from your saved records only. Follow manufacturer intervals and qualified inspections.","Orientación de tus registros. Sigue los intervalos del fabricante y las inspecciones profesionales.")}</p></div>
          <div className={slab}><h3 className="font-extrabold">{w("Maintenance Cost Center","Centro de costos")}</h3><div className="mt-3 grid grid-cols-2 gap-2"><div className={subslab}><p className="text-xs text-[#C7CCD3]/85">{w("Recorded spend · 30 days","Gasto registrado · 30 días")}</p><p className="mt-1 text-xl font-bold text-hd-gold-hi">{money(budget.recorded30,2)}</p></div><div className={subslab}><p className="text-xs text-[#C7CCD3]/85">{w("Upcoming estimates","Estimados próximos")}</p><p className="mt-1 text-xl font-bold text-hd-gold-hi">{budget.estimatedCount?money(budget.estimated,2):"—"}</p></div></div><p className="mt-3 text-xs text-[#C7CCD3]/85">{w("Recorded history total: ","Total registrado: ")}{money(budget.recorded,2)} · {budget.unpriced} {w("events without an estimate","eventos sin estimado")}</p>{data.historyLimited&&<p className="mt-2 text-xs text-amber-300">{w("Cost totals cover shown history only (up to 1,000 records).","Los totales cubren solo el historial visible.")}</p>}</div>
        </div>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-lg font-extrabold"><ClipboardCheck className="size-5 text-hd-gold-hi"/>{w("Service & Repair History","Historial de servicios y reparaciones")}</h2><button type="button" disabled={busy||!activeUnit} className={actionClass} onClick={()=>activeUnit&&open({kind:"service",unitId:activeUnit.id})}><Plus className="size-4"/>{w("Record repair / expense","Registrar reparación / gasto")}</button></div>
      <div className="mt-3 grid gap-3 xl:grid-cols-2">{records.length?records.map(r=><div key={r.id} className={slab}><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-bold">{r.serviceName}</p><p className="mt-1 text-xs text-[#C7CCD3]/85">{units.find(u=>u.id===r.unitId)?unitName(units.find(u=>u.id===r.unitId)!,w):r.unitId} · {r.serviceDate}{r.odometerMiles===null?"":" · "+mileage(r.odometerMiles)}</p></div><span className="font-bold text-hd-gold-hi">{r.costCents===null?"—":money(r.costCents,2)}</span></div>{r.provider&&<p className="mt-2 text-xs text-[#C7CCD3]/85">{r.provider}</p>}{r.notes&&<p className="mt-2 whitespace-pre-wrap break-words text-sm text-[#E1E1E3]">{r.notes}</p>}{attachments("record",r.id,r.unitId)}{r.scheduleId&&evidence.some(e=>e.target==="schedule"&&e.targetId===r.scheduleId)&&<details className="mt-2 text-xs text-[#C7CCD3]/85"><summary className="cursor-pointer">{w("Associated schedule evidence","Evidencia del programa asociado")}</summary>{evidence.filter(e=>e.target==="schedule"&&e.targetId===r.scheduleId&&e.unitId===r.unitId).map(e=><button type="button" key={e.id} className="mt-2 block max-w-full break-all text-left text-hd-gold-hi underline" onClick={()=>void download(e)}>{e.name}</button>)}</details>}</div>):<div className={slab+" xl:col-span-2 text-sm text-[#C7CCD3]/85"}>{w("No completed services recorded. Your real maintenance expenses and receipts will appear here.","No hay servicios completados. Aquí aparecerán tus gastos y recibos.")}</div>}</div>
      {data.evidenceLimited&&<p className="mt-3 text-xs text-amber-300">{w("Only the first 1,000 evidence records are listed. Older attachments remain stored.","Se muestran hasta 1,000 evidencias. Se conservan las anteriores.")}</p>}
    </>}
    <Sheet open={!!form} onOpenChange={next=>{if(!next&&!busy){setForm(null);setError("");}}}>
      <SheetContent side="right" className="w-full overflow-y-auto border-l border-hd-gold/30 bg-[#111214] p-5 text-[#f4f1ea] [&_input]:bg-[#1c1e22] [&_select]:bg-[#1c1e22] sm:max-w-[570px]">
        <SheetTitle className="text-2xl font-extrabold">{formTitle}</SheetTitle><SheetDescription className="text-sm text-[#C7CCD3]/85">{w("Saved to your HaulDirect fleet.","Guardado en tu flota HaulDirect.")}</SheetDescription>
        {error&&<p role="alert" className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
        {form&&<div className="mt-5" key={form.kind+("unitId" in form?form.unitId:"equipmentKind" in form?form.equipmentKind:"")}>
          {form.kind==="register"?<EquipmentForm w={w} busy={busy} act={act} equipmentKind={form.equipmentKind}/>:
          form.kind==="profile"&&editingUnit?<EquipmentForm w={w} busy={busy} act={act} equipmentKind={editingUnit.kind} unit={editingUnit}/>:
          form.kind==="odometer"&&editingUnit?<OdometerForm unit={editingUnit} busy={busy} act={act} w={w}/>:
          form.kind==="schedule"&&editingUnit?<ScheduleForm schedule={form.schedule} unit={editingUnit} units={units} busy={busy} act={act} w={w}/>:
          form.kind==="service"&&editingUnit?<ServiceForm schedule={form.schedule} unit={editingUnit} units={units} busy={busy} act={act} w={w}/>:null}
          <button type="button" className={actionClass+" mt-4 w-full"} disabled={busy} onClick={()=>{setForm(null);setError("");}}>{w("Cancel","Cancelar")}</button>
        </div>}
      </SheetContent>
    </Sheet>
  </section>;
}

function EquipmentCard({unit,events,selected,w,busy,onSelect,onProfile,onOdometer,onSchedule,onAvailability}:{unit:MaintenanceUnit;events:MaintenanceEvent[];selected:boolean;w:W;busy:boolean;onSelect:()=>void;onProfile:()=>void;onOdometer:()=>void;onSchedule:()=>void;onAvailability:()=>void}) {
  const data=summarizeEquipment([unit],events);
  const label=unit.status==="maintenance"?w("Out of service","Fuera de servicio"):data.score===null?w("Setup needed","Falta configuración"):data.counts.due?w("Service due","Servicio vencido"):data.counts.soon?w("Watch","Atención"):w("Schedules current","Programas al día");
  const color=unit.status==="maintenance"||data.counts.due?"#f87171":data.score===null?"#a3a3a3":data.counts.soon?"#fbbf24":"#34d399";
  return <div className={cn(slab,selected&&"border-hd-gold/70")}>
    <button type="button" className="flex w-full items-start gap-3 text-left" onClick={onSelect} aria-pressed={selected}><span className="grid size-11 shrink-0 place-items-center rounded-xl border border-hd-gold/25 bg-hd-gold/10 text-hd-gold-hi"><Truck className="size-6"/></span><span className="min-w-0 flex-1"><strong className="block text-base">{unitName(unit,w)}</strong><span className="mt-0.5 block text-xs font-semibold text-[#C7CCD3]/85">{unitLabel(unit)}</span></span><Pill color={color}>{label}</Pill></button>
    <dl className="mt-4 space-y-2 text-sm"><div className="flex justify-between gap-3"><dt className="text-xs font-bold uppercase text-[#C7CCD3]/85">{w("Mileage","Millas")}</dt><dd className="font-bold">{unit.odometerMiles===null?w("Not recorded","Sin registrar"):mileage(unit.odometerMiles)}</dd></div>{unit.kind==="truck"&&<><div className="flex justify-between gap-3"><dt className="text-xs font-bold uppercase text-[#C7CCD3]/85">{w("MPG baseline","Consumo base")}</dt><dd className="font-bold text-emerald-300">{unit.mpgLoaded!=null?unit.mpgLoaded+" MPG ("+w("loaded","cargado")+")":unit.mpgEmpty!=null?unit.mpgEmpty+" MPG ("+w("empty","vacío")+")":"—"}</dd></div><div className="flex justify-between gap-3"><dt className="text-xs font-bold uppercase text-[#C7CCD3]/85">{w("Fuel","Combustible")}</dt><dd>{unit.fuelType||"—"}</dd></div></>}<div className="flex justify-between gap-3"><dt className="text-xs font-bold uppercase text-[#C7CCD3]/85">{w("Dispatch availability","Disponibilidad")}</dt><dd>{unit.status==="maintenance"?w("Out of service","Fuera de servicio"):w("Available","Disponible")}</dd></div></dl>
    {unit.details&&<p className="mt-2 text-xs text-[#C7CCD3]/85">{unit.details}</p>}
    <div className="mt-4 flex flex-wrap items-center gap-2"><button type="button" className={actionClass} disabled={busy} onClick={onProfile}><Settings2 className="size-4"/>{w("Edit profile","Editar perfil")}</button><button type="button" className={actionClass} disabled={busy} onClick={onOdometer}><Gauge className="size-4"/>{w("Odometer","Odómetro")}</button><button type="button" className={actionClass} disabled={busy} onClick={onSchedule}><Plus className="size-4"/>{w("Schedule","Programa")}</button></div>
    <button type="button" className="mt-3 text-xs font-bold text-[#C7CCD3]/85 underline decoration-neutral-500" disabled={busy} onClick={onAvailability}>{unit.status==="maintenance"?w("Return to available in Dispatch","Habilitar en Despacho"):w("Mark out of service in Dispatch","Marcar fuera de servicio")}</button><p className="mt-2 text-[11px] text-[#C7CCD3]/85">{w("Select card to filter this unit's events and history.","Selecciona la tarjeta para filtrar sus eventos e historial.")}</p>
  </div>;
}
function Attachments({items,busy,w,onUpload,onDownload}:{items:MaintenanceEvidence[];busy:boolean;w:W;onUpload:(file:File)=>void;onDownload:(item:MaintenanceEvidence)=>void}) {
  return <div className="mt-4 border-t border-hd-gold/25 pt-3">
    <label className={cn("inline-flex cursor-pointer items-center gap-2 text-xs font-black uppercase tracking-wide text-hd-gold-hi",busy&&"pointer-events-none opacity-50")}><ImagePlus className="size-4"/>{w("Attach service evidence","Adjuntar evidencia")}<input className="sr-only" type="file" accept="image/jpeg,image/png,application/pdf" disabled={busy} aria-label={w("Attach service evidence","Adjuntar evidencia")} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file)onUpload(file);}}/></label><span className="ml-2 text-[11px] text-[#C7CCD3]/85">{w("JPG, PNG, PDF · max 4 MB","JPG, PNG, PDF · máx. 4 MB")}</span>
    {items.length>0&&<ul className="mt-2 space-y-1">{items.map(e=><li key={e.id}><button type="button" onClick={()=>onDownload(e)} className="flex max-w-full items-center gap-2 break-all text-left text-xs text-hd-gold-hi underline"><FileText className="size-4 shrink-0"/>{e.name}</button></li>)}</ul>}
  </div>;
}

function EquipmentForm({w,busy,act,equipmentKind,unit}:{w:W;busy:boolean;act:Action;equipmentKind:"truck"|"trailer";unit?:MaintenanceUnit}) {
  const [unitId]=useState(()=>unit?.id??crypto.randomUUID());
  const [kind,setKind]=useState(equipmentKind),[unitNumber,setUnitNumber]=useState(unit?.unitNumber??"");
  const [year,setYear]=useState(unit?.year??""),[make,setMake]=useState(unit?.make??""),[model,setModel]=useState(unit?.model??"");
  const [details,setDetails]=useState(unit?.details||(!unit?.make?unit?.specs??"":""));
  const [odometer,setOdometer]=useState(textOrEmpty(unit?.odometerMiles)),[fuel,setFuel]=useState(unit?.fuelType??"");
  const [empty,setEmpty]=useState(textOrEmpty(unit?.mpgEmpty)),[loaded,setLoaded]=useState(textOrEmpty(unit?.mpgLoaded)),[towing,setTowing]=useState(textOrEmpty(unit?.mpgTowing));
  function submit(e:FormEvent){e.preventDefault();void act({action:unit?"saveEquipmentProfile":"registerEquipment",unitId,kind,unitNumber,year,make,model,details,odometerMiles:numberOrNull(odometer),fuelType:kind==="truck"?fuel:"",mpgEmpty:kind==="truck"?numberOrNull(empty):null,mpgLoaded:kind==="truck"?numberOrNull(loaded):null,mpgTowing:kind==="truck"?numberOrNull(towing):null});}
  return <form className="space-y-4" onSubmit={submit}>
    <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
      <Field id="eq-kind" label={w("Equipment type","Tipo de equipo")}><SelectInput id="eq-kind" disabled={!!unit||busy} value={kind} onChange={e=>setKind(e.target.value==="trailer"?"trailer":"truck")}><option value="truck">{w("Truck","Camión")}</option><option value="trailer">{w("Trailer","Remolque")}</option></SelectInput></Field>
      <Field id="eq-unit" label={w("Unit number","Número de unidad")}><TextInput id="eq-unit" value={unitNumber} onChange={e=>setUnitNumber(e.target.value)} disabled={!!unit||busy} required maxLength={20} placeholder={kind==="truck"?"TRK-01":"TRL-01"}/></Field>
      <Field id="eq-year" label={w("Year","Año")}><TextInput id="eq-year" type="number" min={1900} max={new Date().getFullYear()+2} step={1} value={year} onChange={e=>setYear(e.target.value)} placeholder="2024"/></Field>
      <Field id="eq-make" label={w("Make","Marca")}><TextInput id="eq-make" required={!unit} maxLength={60} value={make} onChange={e=>setMake(e.target.value)} placeholder={kind==="truck"?"Chevrolet":"Big Tex"}/></Field>
      <div className="sm:col-span-2"><Field id="eq-model" label={w("Model","Modelo")}><TextInput id="eq-model" required={!unit} maxLength={80} value={model} onChange={e=>setModel(e.target.value)} placeholder={kind==="truck"?"Silverado 3500 DRW":"40 ft gooseneck"}/></Field></div>
      <div className="sm:col-span-2"><Field id="eq-details" label={kind==="truck"?w("Configuration / specifications","Configuración / especificaciones"):w("Type, length, capacity / specifications","Tipo, longitud, capacidad / especificaciones")}><TextInput id="eq-details" maxLength={240} value={details} onChange={e=>setDetails(e.target.value)} placeholder={kind==="truck"?w("Engine, axle, configuration","Motor, eje, configuración"):w("Length, GVWR, trailer configuration","Longitud, GVWR, configuración")}/></Field></div>
      <div className="sm:col-span-2"><Field id="eq-mileage" label={w("Current odometer (mi)","Odómetro actual (millas)")}><TextInput id="eq-mileage" type="number" min={unit?.odometerMiles??0} max={20_000_000} step={1} value={odometer} onChange={e=>setOdometer(e.target.value)} placeholder={kind==="trailer"?w("Optional, if tracked","Opcional, si se registra"):"101900"}/></Field></div>
      {kind==="truck"&&<><Field id="eq-fuel" label={w("Fuel type","Combustible")}><TextInput id="eq-fuel" maxLength={30} value={fuel} onChange={e=>setFuel(e.target.value)} placeholder="Diesel"/></Field><Field id="eq-mpg-empty" label={w("MPG empty","MPG vacío")}><TextInput id="eq-mpg-empty" type="number" min="0.01" max={100} step="0.01" value={empty} onChange={e=>setEmpty(e.target.value)}/></Field><Field id="eq-mpg-loaded" label={w("MPG loaded","MPG cargado")}><TextInput id="eq-mpg-loaded" type="number" min="0.01" max={100} step="0.01" value={loaded} onChange={e=>setLoaded(e.target.value)}/></Field><Field id="eq-mpg-towing" label={w("MPG towing","MPG remolcando")}><TextInput id="eq-mpg-towing" type="number" min="0.01" max={100} step="0.01" value={towing} onChange={e=>setTowing(e.target.value)}/></Field></>}
    </fieldset>
    <p className="text-xs text-[#C7CCD3]/85">{unit?w("Profile details are saved with the existing fleet unit. Its dispatch assignments are unchanged.","Se guardan los detalles sin cambiar asignaciones."):w("Creates one fleet unit shared by Dispatch and Maintenance. Mileage and MPG are optional; no service interval or safety status is inferred.","Crea una unidad compartida por Despacho y Mantenimiento. No se presupone ningún intervalo ni estado de seguridad.")}</p>
    <GoldButton type="submit" loading={busy} className="h-12 text-sm">{unit?w("Save equipment profile","Guardar perfil"):w("Register equipment","Registrar equipo")}</GoldButton>
  </form>;
}
function UnitPicker({unitId,onChange,units,busy,w}:{unitId:string;onChange:(id:string)=>void;units:MaintenanceUnit[];busy:boolean;w:W}){return <Field id="service-unit" label={w("Equipment assigned","Equipo asignado")}><SelectInput id="service-unit" value={unitId} onChange={e=>onChange(e.target.value)} disabled={busy}>{units.map(u=><option key={u.id} value={u.id}>{unitName(u,w)} · {unitLabel(u)}</option>)}</SelectInput></Field>;}
function OdometerForm({unit,busy,act,w}:{unit:MaintenanceUnit;busy:boolean;act:Action;w:W}){
  const [value,setValue]=useState(textOrEmpty(unit.odometerMiles));
  return <form className="space-y-4" onSubmit={e=>{e.preventDefault();void act({action:"setOdometer",unitId:unit.id,odometerMiles:numberOrNull(value)});}}><p className="font-bold">{unitName(unit,w)} · {unitLabel(unit)}</p><Field id="maint-odo" label={w("Current mileage (mi)","Millas actuales")}><TextInput id="maint-odo" type="number" min={unit.odometerMiles??0} max={20_000_000} step={1} required value={value} onChange={e=>setValue(e.target.value)} disabled={busy}/></Field><GoldButton type="submit" loading={busy} className="h-12 text-sm">{w("Save odometer","Guardar odómetro")}</GoldButton></form>;
}
function ScheduleForm({schedule,unit,units,busy,act,w}:{schedule?:MaintenanceSchedule;unit:MaintenanceUnit;units:MaintenanceUnit[];busy:boolean;act:Action;w:W}) {
  const [scheduleId]=useState(()=>schedule?.id??crypto.randomUUID()),[unitId,setUnitId]=useState(unit.id);
  const [name,setName]=useState(schedule?.serviceName??""),[intervalMiles,setIntervalMiles]=useState(textOrEmpty(schedule?.intervalMiles)),[intervalDays,setIntervalDays]=useState(textOrEmpty(schedule?.intervalDays));
  const [dueMiles,setDueMiles]=useState(textOrEmpty(schedule?.nextDueMiles)),[dueDate,setDueDate]=useState(schedule?.nextDueDate??"");
  const [priority,setPriority]=useState<MaintenancePriority>(schedule?.priority??"normal"),[estimate,setEstimate]=useState(schedule?.estimatedCostCents==null?"":String(schedule.estimatedCostCents/100)),[notes,setNotes]=useState(schedule?.notes??"");
  const suggestions=[w("Oil and filter","Aceite y filtro"),w("Tires","Neumáticos"),w("Brakes","Frenos"),w("Axle and bearings","Eje y rodamientos"),w("Annual inspection","Inspección anual"),w("Registration renewal","Renovación de registro"),w("Insurance renewal","Renovación de seguro")];
  function submit(e:FormEvent){e.preventDefault();void act({action:"saveSchedule",unitId,scheduleId,serviceName:name,intervalMiles:numberOrNull(intervalMiles),intervalDays:numberOrNull(intervalDays),nextDueMiles:numberOrNull(dueMiles),nextDueDate:dueDate,priority,estimatedCostCents:costOrNull(estimate),notes});}
  return <form className="space-y-4" onSubmit={submit}>
    {schedule?<p className="font-bold">{unitName(unit,w)}</p>:<UnitPicker unitId={unitId} onChange={setUnitId} units={units} busy={busy} w={w}/>}
    <Field id="maint-service-name" label={w("Service type","Tipo de servicio")}><TextInput id="maint-service-name" required maxLength={100} value={name} onChange={e=>setName(e.target.value)} disabled={busy}/></Field>
    {!schedule&&<div className="flex flex-wrap gap-1.5">{suggestions.map(label=><button type="button" key={label} onClick={()=>setName(label)} disabled={busy} className="rounded-full border border-[#38383b] px-2.5 py-1 text-xs text-[#C7CCD3]/85 hover:border-hd-gold">{label}</button>)}</div>}
    <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
      <Field id="maint-next-date" label={w("Due date","Fecha de vencimiento")}><TextInput id="maint-next-date" type="date" value={dueDate} required={intervalDays!==""} onChange={e=>setDueDate(e.target.value)}/></Field>
      <Field id="maint-next-mi" label={w("Due odometer (mi)","Odómetro de vencimiento")}><TextInput id="maint-next-mi" type="number" min={0} max={20_000_000} step={1} required={intervalMiles!==""} value={dueMiles} onChange={e=>setDueMiles(e.target.value)}/></Field>
      <Field id="maint-interval-days" label={w("Repeat every (days) · optional","Repetir cada (días) · opcional")}><TextInput id="maint-interval-days" type="number" min={1} max={3650} step={1} value={intervalDays} onChange={e=>setIntervalDays(e.target.value)}/></Field>
      <Field id="maint-interval-mi" label={w("Repeat every (mi) · optional","Repetir cada (millas) · opcional")}><TextInput id="maint-interval-mi" type="number" min={1} max={500000} step={1} value={intervalMiles} onChange={e=>setIntervalMiles(e.target.value)}/></Field>
      <Field id="maint-priority" label={w("Priority","Prioridad")}><SelectInput id="maint-priority" value={priority} onChange={e=>setPriority(e.target.value as MaintenancePriority)}><option value="normal">{w("Normal","Normal")}</option><option value="high">{w("High","Alta")}</option><option value="critical">{w("Critical","Crítica")}</option></SelectInput></Field>
      <Field id="maint-estimate" label={w("Estimated cost (USD)","Costo estimado (USD)")}><TextInput id="maint-estimate" type="number" min={0} max={1_000_000} step="0.01" value={estimate} onChange={e=>setEstimate(e.target.value)}/></Field>
      <div className="sm:col-span-2"><Field id="maint-schedule-notes" label={w("Notes","Notas")}><textarea id="maint-schedule-notes" rows={3} maxLength={1500} value={notes} onChange={e=>setNotes(e.target.value)} className="w-full rounded-lg border border-hd-gold/30 bg-[#1c1e22] p-3 text-sm"/></Field></div>
    </fieldset>
    <p className="text-xs text-[#C7CCD3]/85">{w("Choose a due date or due mileage, or both. Leave repeat intervals blank for a one-time event. Use the manufacturer's recommended intervals; no defaults are assumed.","Selecciona fecha o kilometraje. Deja intervalos en blanco para un solo evento. Usa los intervalos del fabricante.")}</p>
    <GoldButton type="submit" loading={busy} disabled={!dueDate&&!dueMiles} className="h-12 text-sm">{w("Save maintenance schedule","Guardar programa")}</GoldButton>
  </form>;
}
function ServiceForm({schedule,unit,units,busy,act,w}:{schedule?:MaintenanceSchedule;unit:MaintenanceUnit;units:MaintenanceUnit[];busy:boolean;act:Action;w:W}) {
  const [recordId]=useState(()=>crypto.randomUUID()),[unitId,setUnitId]=useState(unit.id);
  const [name,setName]=useState(schedule?.serviceName??""),[date,setDate]=useState(localDate()),[miles,setMiles]=useState(textOrEmpty(unit.odometerMiles)),[cost,setCost]=useState(""),[provider,setProvider]=useState(""),[notes,setNotes]=useState("");
  function submit(e:FormEvent){e.preventDefault();void act({action:"recordService",unitId,recordId,scheduleId:schedule?.id??"",serviceName:name,serviceDate:date,odometerMiles:numberOrNull(miles),costCents:costOrNull(cost),provider,notes});}
  return <form className="space-y-4" onSubmit={submit}>
    {schedule?<><p className="font-bold">{unitName(unit,w)} · {schedule.serviceName}</p><p className="text-sm text-[#C7CCD3]/85">{schedule.intervalMiles===null&&schedule.intervalDays===null?w("Completes this one-time event and saves its history.","Completa este evento único y guarda su historial."):w("Completes this service and advances the repeating schedule.","Completa el servicio y actualiza el programa recurrente.")}</p></>:<><UnitPicker unitId={unitId} onChange={id=>{setUnitId(id);setMiles(textOrEmpty(units.find(u=>u.id===id)?.odometerMiles));}} units={units} busy={busy} w={w}/><Field id="maint-record-name" label={w("Service / repair","Servicio / reparación")}><TextInput id="maint-record-name" required maxLength={100} value={name} onChange={e=>setName(e.target.value)} disabled={busy}/></Field></>}
    <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
      <Field id="maint-record-date" label={w("Completion date","Fecha de finalización")}><TextInput id="maint-record-date" type="date" max={localDate()} required value={date} onChange={e=>setDate(e.target.value)}/></Field>
      <Field id="maint-record-mi" label={w("Service odometer (mi)","Odómetro de servicio")}><TextInput id="maint-record-mi" type="number" min={0} max={20_000_000} step={1} required={!!schedule&&schedule.intervalMiles!==null} value={miles} onChange={e=>setMiles(e.target.value)}/></Field>
      <Field id="maint-record-cost" label={w("Actual total cost (USD)","Costo total real (USD)")}><TextInput id="maint-record-cost" type="number" min={0} max={1_000_000} step="0.01" value={cost} onChange={e=>setCost(e.target.value)}/></Field>
      <Field id="maint-record-provider" label={w("Service provider","Proveedor")}><TextInput id="maint-record-provider" maxLength={120} value={provider} onChange={e=>setProvider(e.target.value)}/></Field>
      <div className="sm:col-span-2"><Field id="maint-record-notes" label={w("Service notes","Notas del servicio")}><textarea id="maint-record-notes" rows={3} maxLength={1500} value={notes} onChange={e=>setNotes(e.target.value)} className="w-full rounded-lg border border-hd-gold/30 bg-[#1c1e22] p-3 text-sm"/></Field></div>
    </fieldset>
    <p className="text-xs text-[#C7CCD3]/85">{w("Attach the receipt, photo or PDF to the saved history record.","Adjunta recibos, fotos o PDF al registro guardado.")}</p>
    <GoldButton type="submit" loading={busy} className="h-12 text-sm">{w("Save completed service","Guardar servicio completado")}</GoldButton>
  </form>;
}
