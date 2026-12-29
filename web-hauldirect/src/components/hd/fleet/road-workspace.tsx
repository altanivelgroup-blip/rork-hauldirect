import { useState } from "react";
import { AlertTriangle, ArrowUpRight, ChevronRight, Compass, MapPin, Navigation, Phone, Plus, Route, Search, ShieldAlert, Trash2 } from "lucide-react";
import { Card, GoldButton } from "@/components/hd/brand";
import { Field, SelectInput, TextInput } from "@/components/hd/fields";
import type { FleetSnapshot } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";
import { laneMatches, navigationUrl, quoteRPM, rankQuotes, stopAddress } from "@/lib/road-tools";
import type { BackhaulQuote, MapProvider } from "@/lib/road-tools";
import { vehicleLabel, workspaceLabel } from "@/lib/transport-workspace";
import { Drawer } from "@/components/hd/fleet/forms";

const fieldClass="h-12 w-full rounded-lg text-base";
export function RoadWorkspace({data,lang,review=false,onNew,onDispatch,sosOpen,onSosOpen}:{data:FleetSnapshot;lang:Lang;review?:boolean;sosOpen:boolean;onSosOpen:(open:boolean)=>void;onNew:()=>void;onDispatch:()=>void}) {
  const w=(en:string,es:string)=>workspaceLabel(lang,en,es);
  const active=data.loads.filter(l=>l.status!=="delivered");
  const [loadId,setLoadId]=useState("");
  const load=active.find(l=>l.id===loadId)||active[0];
  const [stop,setStop]=useState<"pickup"|"delivery">("pickup");
  const [destination,setDestination]=useState("");
  const address=load?stopAddress(load,stop):destination.trim();
  const [from,setFrom]=useState(""); const [to,setTo]=useState("");
  const [quotes,setQuotes]=useState<BackhaulQuote[]>([]);
  const [quote,setQuote]=useState({pickup:"",delivery:"",pay:"",loaded:"",empty:""});
  const [returnFrom,setReturnFrom]=useState("");const [returnTo,setReturnTo]=useState("");

  const candidates=rankQuotes(quotes,returnFrom,returnTo);
  const candidate={id:"",pickup:quote.pickup,delivery:quote.delivery,pay:Number(quote.pay),loaded:Number(quote.loaded),empty:Number(quote.empty||0)};
  const valid=quoteRPM(candidate)!==null;
  const matches=active.filter(l=>laneMatches(l,from,to));
  return <section className="mt-5 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-3xl font-black tracking-tight">{w("Road command","Control de ruta")}</h1><p className="mt-1 text-sm text-[#C7CCD3]">{w("Plan your next stop, return load and equipment on the road.","Planifica tu parada, carga de regreso y equipo.")}</p></div><button type="button" onClick={()=>onSosOpen(true)} className="flex min-h-12 items-center gap-2 rounded-xl border border-red-400/60 bg-red-500/10 px-4 font-bold text-red-300"><ShieldAlert className="size-5"/> SOS</button></div>
    <div className="grid items-start gap-4 xl:grid-cols-2">
    <Card className="space-y-4 rounded-2xl p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Navigation className="size-5 text-hd-gold-hi"/>{w("Next stop navigation","Navegación a la siguiente parada")}</h2>
      {load ? <><Field id="road-load" label={w("Select active shipment","Seleccionar envío activo")}><SelectInput id="road-load" className={fieldClass} value={load.id} onChange={e=>{setLoadId(e.target.value);setStop("pickup");}}>{active.map(l=><option key={l.id} value={l.id}>{l.reference} · {l.originCity} → {l.destCity}</option>)}</SelectInput></Field>
      <div className="grid grid-cols-2 gap-2">{(["pickup","delivery"] as const).map(phase=><button key={phase} type="button" aria-pressed={stop===phase} onClick={()=>setStop(phase)} className={`min-h-12 rounded-lg border border-hd-gold/30 px-3 font-semibold ${stop===phase?"bg-hd-gold/20 text-hd-gold-hi":""}`}>{phase==="pickup"?w("Pickup","Recogida"):w("Delivery","Entrega")}</button>)}</div></> : <Field id="road-destination" label={w("Destination address","Dirección de destino")}><TextInput id="road-destination" className={fieldClass} value={destination} onChange={e=>setDestination(e.target.value)} placeholder={w("Street, city, state or ZIP","Dirección, ciudad, estado o ZIP")}/></Field>}
      {address&&<p className="flex items-start gap-2 rounded-lg bg-[#0F1A2B] p-3 text-sm"><MapPin className="size-5 shrink-0 text-hd-gold-hi"/>{address}</p>}
      {review&&<p className="text-xs text-[#C7CCD3]">{w("Preview: external maps open only when you choose a provider. Use test addresses.","Vista de prueba: los mapas se abren solo si eliges un proveedor.")}</p>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">{([{id:"google",name:"Google Maps"},{id:"apple",name:"Apple Maps"},{id:"waze",name:"Waze"}] as const).map(({id,name})=>{const url=navigationUrl(id as MapProvider,address);return url?<a key={id} href={url} target="_blank" rel="noopener noreferrer" className="flex min-h-12 items-center justify-center gap-1.5 rounded-lg border border-hd-gold/40 px-2 text-sm font-semibold text-hd-gold-hi">{name}<ArrowUpRight className="size-4"/></a>:<button key={id} type="button" disabled className="min-h-12 rounded-lg border border-hd-gold/25 text-sm opacity-40">{name}</button>;})}</div>
      <p className="text-xs text-[#C7CCD3]">{w("External map directions are not verified truck routes. Check restrictions and use while parked.","Las rutas externas no están verificadas para camiones. Comprueba restricciones y usa con el vehículo estacionado.")}</p>
    </Card>
    <Card className="space-y-4 rounded-2xl p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Search className="size-5 text-hd-gold-hi"/>{w("Search my loads","Buscar mis cargas")}</h2>
      <div className="grid gap-3 sm:grid-cols-2"><Field id="lane-from" label={w("Pickup city or state","Ciudad o estado de recogida")}><TextInput id="lane-from" value={from} onChange={e=>setFrom(e.target.value)} className={fieldClass} placeholder="Las Vegas, NV"/></Field><Field id="lane-to" label={w("Delivery city or state","Ciudad o estado de entrega")}><TextInput id="lane-to" value={to} onChange={e=>setTo(e.target.value)} className={fieldClass} placeholder="Phoenix, AZ"/></Field></div>
      <p className="text-xs text-[#C7CCD3]">{matches.length} {w("active recorded loads · not an external marketplace","cargas activas registradas · no es un mercado externo")}</p>
      {matches.slice(0,25).map(l=><button type="button" key={l.id} onClick={()=>{setLoadId(l.id);setStop(l.status==="in_transit"?"delivery":"pickup");}} className="flex w-full items-center gap-3 rounded-xl bg-[#0F1A2B] p-3 text-left"><div className="min-w-0 flex-1"><p className="text-xs text-hd-gold-hi">{l.reference}</p><p className="font-semibold">{l.originCity}, {l.originState} → {l.destCity}, {l.destState}</p><p className="text-sm text-[#C7CCD3]">{vehicleLabel(l)}</p></div><ChevronRight className="size-5 shrink-0"/></button>)}
      {!matches.length&&<p className="rounded-xl border border-dashed border-hd-gold/30 p-4 text-sm text-[#C7CCD3]">{w("No active loads match this corridor.","Ninguna carga activa coincide con esta ruta.")}</p>}
      <button type="button" className="min-h-12 w-full rounded-lg border border-hd-gold/30 text-sm font-semibold text-hd-gold-hi" onClick={onDispatch}>{w("Open dispatch board","Abrir panel de despacho")}</button>
    </Card>
    <Card className="space-y-4 rounded-2xl p-4 sm:p-5 xl:col-span-2">
      <div><h2 className="flex items-center gap-2 text-lg font-bold"><Route className="size-5 text-hd-gold-hi"/>{w("Backhaul planner","Planificador de regreso")}</h2><p className="mt-1 text-sm text-[#C7CCD3]">{w("Compare your own quotes by corridor match and gross rate per total mile. No live load-board or AI feed is connected.","Compara tus propias cotizaciones por ruta e ingreso bruto por milla total. No hay conexión con un mercado o IA.")}</p></div>
      {load&&<button type="button" onClick={()=>{setReturnFrom(load.destCity+", "+load.destState);setReturnTo(load.originCity+", "+load.originState);}} className="min-h-11 rounded-lg border border-hd-gold/40 px-3 text-sm font-semibold text-hd-gold-hi">{w("Use selected load's return corridor","Usar ruta de regreso del envío")}</button>}
      <div className="grid gap-3 sm:grid-cols-2"><Field id="return-from" label={w("Return pickup area","Origen de regreso")}><TextInput className={fieldClass} id="return-from" value={returnFrom} onChange={e=>setReturnFrom(e.target.value)}/></Field><Field id="return-to" label={w("Preferred destination","Destino preferido")}><TextInput className={fieldClass} id="return-to" value={returnTo} onChange={e=>setReturnTo(e.target.value)}/></Field></div>
      <div className="rounded-xl border border-hd-gold/25 p-4"><h3 className="mb-3 font-semibold">{w("Add a quote you found","Agregar cotización encontrada")}</h3><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {([{key:"pickup",en:"Pickup",es:"Recogida"},{key:"delivery",en:"Delivery",es:"Entrega"},{key:"pay",en:"Gross pay ($)",es:"Pago bruto ($)"},{key:"loaded",en:"Loaded miles",es:"Millas con carga"},{key:"empty",en:"Empty miles",es:"Millas vacío"}] as const).map(({key,en,es})=><Field key={key} id={"quote-"+key} label={w(en,es)}><TextInput id={"quote-"+key} className={fieldClass} type={key==="pickup"||key==="delivery"?"text":"number"} min={0} value={quote[key]} onChange={e=>setQuote(old=>({...old,[key]:e.target.value}))}/></Field>)}</div><GoldButton className="mt-3 h-12 w-full rounded-lg sm:w-auto" disabled={!valid} onClick={()=>{setQuotes(old=>[...old,{...candidate,id:crypto.randomUUID()}]);setQuote({pickup:"",delivery:"",pay:"",loaded:"",empty:""});}}><Plus className="size-4"/>{w("Compare quote","Comparar cotización")}</GoldButton></div>
      {candidates.length>0&&<div className="space-y-2">{candidates.map(q=><div key={q.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-hd-gold/20 p-3"><div className="min-w-0 flex-1"><p className="font-semibold break-words">{q.pickup} → {q.delivery}</p><p className="text-xs text-[#C7CCD3]">${q.pay.toFixed(2)} · {q.loaded+q.empty} mi</p></div><span className="font-bold text-hd-gold-hi">${quoteRPM(q)!.toFixed(2)}/mi</span><button type="button" aria-label={w("Remove quote","Eliminar cotización")} onClick={()=>setQuotes(old=>old.filter(item=>item.id!==q.id))} className="grid size-11 place-items-center rounded-lg border border-hd-gold/20"><Trash2 className="size-4"/></button></div>)}</div>}
      <p className="text-xs text-[#C7CCD3]">{w("Quotes are temporary and manually entered. This is gross revenue, not profit, market availability or an automatic booking.","Cotizaciones temporales y manuales; ingresos brutos, no ganancias ni reservas automáticas.")}</p>
      {data.me.role==="owner"&&<GoldButton className="h-12 rounded-lg sm:w-auto" onClick={onNew}>{w("Create shipment / load","Crear envío / carga")}</GoldButton>}
    </Card>
    </div>
    <Card className="rounded-2xl p-4"><h2 className="flex items-center gap-2 font-bold"><Compass className="size-5 text-hd-gold-hi"/>{w("Load-board connections","Conexiones a mercados de carga")}</h2><div className="mt-3 grid gap-2 sm:grid-cols-3">{["Super Dispatch","Central Dispatch","Shippy"].map(name=><div key={name} className="rounded-xl border border-hd-gold/20 p-3"><p className="font-semibold">{name}</p><p className="mt-1 text-xs text-[#C7CCD3]">{w("Not connected · API access required","Sin conexión · requiere acceso API")}</p></div>)}</div></Card>
    <Drawer open={sosOpen} title={w("SOS · Roadside assistance","SOS · Asistencia en carretera")} onClose={()=>onSosOpen(false)}><div className="space-y-4"><p className="flex items-start gap-2 rounded-xl border border-red-400/30 p-3 text-sm"><AlertTriangle className="size-5 shrink-0 text-red-300"/>{w("No live SOS service is connected here. This panel does not send an incident, notify HQ or share your location.","No hay servicio SOS conectado. Este panel no crea incidentes, avisa a HQ ni comparte tu ubicación.")}</p><p className="text-sm">{w("If there is immediate danger in the United States, call 911. For a breakdown, contact your roadside assistance provider.","Si existe peligro inmediato en EE. UU., llama al 911. Para una avería, llama a tu proveedor de asistencia.")}</p>{review?<button type="button" disabled className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border border-red-400/50 text-red-300 opacity-60"><Phone className="size-5"/>{w("Emergency call disabled in preview","Llamada desactivada en prueba")}</button>:<a href="tel:911" className="flex min-h-12 items-center justify-center gap-2 rounded-lg bg-red-600 px-4 font-bold text-white"><Phone className="size-5"/>{w("Call 911 for emergencies","Llamar al 911 en emergencias")}</a>}<p className="text-sm text-[#C7CCD3]">{w("In builder preview, do not place a test emergency call.","No hagas llamadas de prueba a emergencia.")}</p></div></Drawer>
  </section>;
}
