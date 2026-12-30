import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronRight, MapPin, MessageSquare, Radio, RefreshCw, Truck } from "lucide-react";
import { operatorFetch } from "@/components/hd/operator-shell";
import { TrackingMap } from "./map";
import { useTracking } from "./center";
import { statusOf, transportMoving } from "@/lib/tracking/model";
import type { TrackingRow } from "@/lib/tracking/model";
import { requestPlannedRoad, roadIssue, roadProgress, stopUsable } from "@/lib/tracking/stadiaLiveRoad";
import type { PlannedRoad } from "@/lib/tracking/stadiaLiveRoad";
import type { MessageSnapshot } from "@/lib/tracking/messages";
import type { Lang } from "@/lib/fleet-i18n";

const badge="flex min-h-10 items-center gap-2 rounded-lg border border-hd-gold/25 bg-[#141A24] px-3 py-2 text-xs";
const action="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-hd-gold/40 px-3 text-sm font-semibold text-hd-gold-hi";
type SavedRoad={signature:string;road?:PlannedRoad;error?:string};
function signature(row:TrackingRow){return JSON.stringify([row.pickup,row.delivery])}
function place(stop:TrackingRow["pickup"]){return [stop.city,stop.state].filter(Boolean).join(", ")||stop.zip||"—"}
const statusLabels={off:["Not sharing","Sin compartir"],waiting:["Waiting for GPS","Esperando GPS"],moving:["Moving","En movimiento"],stopped:["Stopped","Detenido"],unknown:["Live GPS","GPS en vivo"],stale:["Stale GPS","GPS desactualizado"]} as const;

/** Shipper Center pattern: operations ribbon -> wide map -> active shipment cards.
 * The existing dispatch boards and mutations are deliberately kept intact below.
 */
export function DispatchOverview({user,lang,onTracking,onMessages}:{user:User;lang:Lang;onTracking:(key?:string)=>void;onMessages:()=>void}){
  const t=(en:string,es:string)=>lang==="es"?es:en;
  const tracking=useTracking(user), rows=tracking.data?.rows??[];
  const inbox=useQuery({queryKey:["shipment-messages",user.uid],queryFn:()=>operatorFetch<MessageSnapshot>(user,"/api/fleet/messages"),refetchInterval:15000,retry:1});
  const [selected,setSelected]=useState(""),[roads,setRoads]=useState<Record<string,SavedRoad>>({});
  const attempted=useRef(new Map<string,SavedRoad>()), denied=useRef(false);
  // Stable input prevents repeated API calls on every 15-second GPS update.
  const planKey=JSON.stringify(rows.filter(row=>stopUsable(row.pickup)&&stopUsable(row.delivery)).slice(0,20).map(row=>[row.key,signature(row)]));
  useEffect(()=>{
    let active=true;
    const work=rows.filter(row=>stopUsable(row.pickup)&&stopUsable(row.delivery)).slice(0,20);
    void (async()=>{
      for(const row of work){
        if(!active||denied.current)break;
        const sig=signature(row),old=attempted.current.get(row.key);
        if(old?.signature===sig)continue;
        try{const road=await requestPlannedRoad(row.pickup,row.delivery);if(!active)return;const next={signature:sig,road};attempted.current.set(row.key,next);setRoads(prev=>({...prev,[row.key]:next}));}
        catch(e){if(!active)return;const error=roadIssue(e),next={signature:sig,error};attempted.current.set(row.key,next);setRoads(prev=>({...prev,[row.key]:next}));if(error==="Mapping access denied"||error==="Mapping quota reached")denied.current=true;}
      }
    })();
    return()=>{active=false};
  },[planKey]);
  const data=rows.map(row=>({row,road:roads[row.key]?.signature===signature(row)?roads[row.key].road:undefined}));
  const missingAccess=Object.values(roads).some(r=>r.error==="Mapping access denied");
  const live=rows.filter(row=>["moving","stopped","unknown"].includes(statusOf(row)));
  const moving=rows.filter(row=>statusOf(row)==="moving").length,stopped=rows.filter(row=>statusOf(row)==="stopped").length,stale=rows.filter(row=>statusOf(row)==="stale").length;
  return <section className="mt-4" aria-label={t("Dispatch command map","Mapa de despacho")}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className={badge}><Radio className={tracking.isError?"size-4 text-red-300":"size-4 text-emerald-400"}/><strong>{tracking.isError?t("Connection issue","Error de conexión"):tracking.isPending?t("Loading","Cargando"):t("Live records","Registros en vivo")}</strong></div>
        <div className={badge}><strong className="text-hd-gold-hi">{tracking.data?rows.length:"—"}</strong>{t("Active transports","Transportes activos")}</div>
        <div className={badge}><strong className="text-emerald-300">{tracking.data?moving:"—"}</strong>{t("Moving","En movimiento")}</div>
        <div className={badge}><strong className="text-amber-300">{tracking.data?stopped:"—"}</strong>{t("Stopped","Detenidos")}</div>
        <div className={badge}><strong className="text-[#C7CCD3]">{tracking.data?stale:"—"}</strong>{t("Stale GPS","GPS desactualizado")}</div>
        <button type="button" className={badge} onClick={onMessages}><MessageSquare className="size-4 text-hd-gold-hi"/><strong>{inbox.data?inbox.data.conversations.filter(r=>r.unread).length:"—"}</strong>{t("Unread","Sin leer")}</button>
      </div>
      <div className="flex flex-wrap gap-2"><button type="button" className={action} onClick={()=>{void tracking.refetch();void inbox.refetch()}}><RefreshCw className="size-4"/>{t("Refresh","Actualizar")}</button><button type="button" className={action} onClick={()=>onTracking(selected||undefined)}>{t("Open Tracking Center","Centro de seguimiento")}<ArrowRight className="size-4"/></button></div>
    </div>
    {tracking.isError&&<p role="alert" className="mb-3 rounded-lg border border-red-500/40 p-3 text-sm text-red-300">{tracking.error.message}</p>}
    <TrackingMap wide items={data} selected={selected} onSelect={setSelected} lang={lang}/>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#C7CCD3]"><span>{live.length} {t("with recent GPS","con GPS reciente")} · {rows.length-live.length} {t("without recent GPS","sin GPS reciente")}{missingAccess?" · "+t("Road provider access denied","Acceso al proveedor de rutas denegado"):""}</span>{selected&&<button type="button" onClick={()=>setSelected("")} className="font-semibold text-hd-gold-hi">{t("Show all transports","Ver todos los transportes")}</button>}</div>
    <div className="mb-3 mt-5 flex items-center justify-between"><h2 className="text-lg font-bold">{t("Active transports","Transportes activos")}</h2><button type="button" className="flex items-center gap-1 text-xs font-semibold text-hd-gold-hi" onClick={()=>onTracking()}>{t("View all","Ver todos")}<ChevronRight className="size-4"/></button></div>
    {rows.length?<div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">{data.map(({row,road})=>{
      const status=statusOf(row),percent=row.fix&&road&&transportMoving(row)&&["moving","stopped","unknown"].includes(status)?roadProgress(road.points,[row.fix.lat,row.fix.lng]):undefined;
      return <article key={row.key} className={"overflow-hidden rounded-xl border bg-[#141A24] "+(selected===row.key?"border-hd-gold":"border-hd-gold/25")}>
        <div className="bg-[#1B2839] p-4"><div className="flex flex-wrap items-center justify-between gap-2"><span className="rounded-full border border-hd-gold/30 px-2 py-1 text-[11px] font-semibold text-hd-gold-hi">{row.status.replaceAll("_"," ")}</span><span className="font-mono text-xs text-[#C7CCD3]">{row.reference}</span></div><Truck className="my-4 size-8 text-hd-gold-hi"/><h3 className="font-bold">{row.vehicle||row.reference}</h3></div>
        <div className="p-4"><div className="flex items-center justify-between gap-2"><div><p className="text-[11px] text-[#C7CCD3]">{t("Pickup","Recogida")}</p><p className="text-sm font-semibold">{place(row.pickup)}</p></div><ArrowRight className="size-4 shrink-0 text-hd-gold-hi"/><div className="text-right"><p className="text-[11px] text-[#C7CCD3]">{t("Delivery","Entrega")}</p><p className="text-sm font-semibold">{place(row.delivery)}</p></div></div>
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/10 pt-3"><p className="text-xs text-[#C7CCD3]"><MapPin className="mr-1 inline size-3"/>{statusLabels[status][lang==="es"?1:0]}</p>{percent!==undefined&&<span className="text-xs font-bold text-emerald-300">{percent}%</span>}</div>
        {percent!==undefined&&<div className="mt-2 h-1.5 rounded-full bg-white/10"><div className="h-full rounded-full bg-emerald-400" style={{width:percent+"%"}}/></div>}
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={"flex-1 "+action} onClick={()=>onTracking(row.key)}>{t("Open tracking","Abrir seguimiento")}<ArrowRight className="size-4"/></button>{row.source==="request"&&<Link to="/operator/jobs/$id" params={{id:row.id}} className={"flex-1 "+action}>{t("Manage request","Gestionar solicitud")}</Link>}</div></div>
      </article>
    })}</div>:<div className="rounded-xl border border-hd-gold/25 bg-[#141A24] p-5 text-center text-sm text-[#C7CCD3]">{tracking.isPending?t("Loading transport records…","Cargando registros…"):tracking.isError?t("Transport records unavailable.","Registros no disponibles."):t("No active transports yet.","No hay transportes activos.")}</div>}
  </section>
}
