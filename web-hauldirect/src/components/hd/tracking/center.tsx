import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { useEffect, useRef, useState } from "react";
import { LocateFixed, MapPin, RefreshCw, Radio, Truck } from "lucide-react";
import { operatorFetch } from "@/components/hd/operator-shell";
import { TrackingMap } from "./map";
import { requestPlannedRoad, roadIssue, roadProgress, stopUsable } from "@/lib/tracking/stadiaLiveRoad";
import type { PlannedRoad } from "@/lib/tracking/stadiaLiveRoad";
import { statusOf, transportMoving } from "@/lib/tracking/model";
import type { TrackingRow, TrackingSnapshot } from "@/lib/tracking/model";
import type { Lang } from "@/lib/fleet-i18n";

const url="/api/fleet/tracking";
const queryKey=(uid:string)=>["live-tracking",uid];
const action="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-hd-gold/40 px-4 text-sm font-semibold text-hd-gold-hi disabled:opacity-40";
const card="rounded-xl border border-hd-gold/25 bg-[#141A24] p-4";
const labels={off:["Not sharing","No comparte"],waiting:["Waiting for GPS","Esperando GPS"],moving:["Moving","En movimiento"],stopped:["Stopped","Detenido"],unknown:["Live GPS · speed unavailable","GPS en vivo · velocidad desconocida"],stale:["GPS stale","GPS desactualizado"]} as const;
const place=(x:TrackingRow["pickup"])=>[x.city,x.state].filter(Boolean).join(", ")||x.zip||"—";
export function useTracking(user:User) {
  return useQuery({queryKey:queryKey(user.uid),queryFn:()=>operatorFetch<TrackingSnapshot>(user,url),refetchInterval:15000,retry:1});
}
type Session={row:TrackingRow;id:string;watch?:number;last:number;busy:boolean;stopping:boolean};
function ShareLocation({user,row,lang}:{user:User;row:TrackingRow;lang:Lang}) {
  const t=(en:string,es:string)=>lang==="es"?es:en;
  const current=useRef<Session|null>(null);
  const client=useQueryClient();
  const [running,setRunning]=useState(false),[starting,setStarting]=useState(false),[notice,setNotice]=useState(""),[error,setError]=useState("");
  const request=(session:Session,action:string,extra:Record<string,unknown>={})=>operatorFetch<{ok:boolean;applied:boolean;timestampMs:number|null}>(user,url,{method:"POST",body:JSON.stringify({source:session.row.source,id:session.row.id,session:session.id,action,...extra})});
  const detach=(session:Session)=>{
    session.stopping=true;
    if(session.watch!==undefined)navigator.geolocation.clearWatch(session.watch);
    if(current.current===session)current.current=null;
  };
  useEffect(()=>()=>{const s=current.current;if(s){detach(s);void request(s,"stop").catch(()=>{});}},[user.uid,row.key]);
  async function stop() {
    const s=current.current;if(!s)return;
    if(s.watch!==undefined)navigator.geolocation.clearWatch(s.watch);
    s.stopping=true;
    try{const ack=await request(s,"stop");current.current=null;setRunning(false);setNotice(ack.applied?t("Location sharing stopped.","Ubicación detenida."):t("This device stopped; its server session was already replaced or unavailable.","Este dispositivo se detuvo; la sesión anterior ya no está disponible."));setError("");}
    catch(e){setError(e instanceof Error?e.message:t("Could not stop on server; no more fixes will be sent. Retry Stop.","No se envían más posiciones. Reintente detener."));}
    void client.invalidateQueries({queryKey:queryKey(user.uid)});
  }
  useEffect(()=>{
    const hide=()=>{if(document.visibilityState!=="visible"&&current.current){void stop();}};
    document.addEventListener("visibilitychange",hide);return()=>document.removeEventListener("visibilitychange",hide);
  },[user.uid,row.key]);
  async function start() {
    if(!navigator.geolocation){setError(t("This browser does not support GPS.","Este navegador no admite GPS."));return;}
    if(current.current)return;
    setStarting(true);setError("");setNotice("");
    const s:Session={row,id:crypto.randomUUID(),last:0,busy:false,stopping:false};
    current.current=s;
    try{
      // Only reserve the server session once the device has granted access and supplied a fix.
      const first=await new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,maximumAge:0,timeout:30000}));
      if(current.current!==s||s.stopping||document.visibilityState!=="visible"){detach(s);return;}
      await request(s,"start");
      if(current.current!==s||s.stopping){await request(s,"stop");return;}
      setRunning(true);
      setNotice(t("Waiting for the first confirmed GPS update. Keep this page visible.","Esperando la primera posición confirmada. Mantenga esta página visible."));
      const publish=(pos:GeolocationPosition)=>{
        if(current.current!==s||s.stopping||s.busy||document.visibilityState!=="visible"||Date.now()-s.last<20000)return;
        s.busy=true;s.last=Date.now();
        const c=pos.coords;
        void request(s,"location",{lat:c.latitude,lng:c.longitude,timestampMs:pos.timestamp,speedMph:c.speed===null?null:c.speed*2.2369362921,headingDegrees:c.heading}).then(ack=>{
          if(current.current===s&&!s.stopping&&ack.applied&&ack.timestampMs===pos.timestamp){setNotice(t("GPS update confirmed at ","GPS confirmado a las ")+new Date().toLocaleTimeString());setError("");void client.invalidateQueries({queryKey:queryKey(user.uid)});}
        }).catch(e=>{if(current.current===s&&!s.stopping)setError(e instanceof Error?e.message:t("GPS update failed.","Error al enviar GPS."));}).finally(()=>{s.busy=false});
      };
      publish(first);
      s.watch=navigator.geolocation.watchPosition(publish,e=>{if(current.current===s&&!s.stopping){setError(t("GPS unavailable: ","GPS no disponible: ")+e.message);if(e.code===1)void stop();}},{enableHighAccuracy:true,maximumAge:0,timeout:30000});
    }catch(e){detach(s);void request(s,"stop").catch(()=>{});setRunning(false);setError(e instanceof Error?e.message:t("Unable to start sharing.","No se pudo compartir."));}
    finally{setStarting(false);}
  }
  return <div className="mt-3 border-t border-hd-gold/15 pt-3">
    {running?<button type="button" className={action} onClick={()=>void stop()}>{t("Stop GPS sharing","Detener GPS")}</button>:<button type="button" disabled={starting||!row.canShare} className={action} onClick={()=>void start()}><LocateFixed className="size-4"/>{starting?t("Starting…","Iniciando…"):t("Start GPS sharing","Compartir GPS")}</button>}
    <p className="mt-2 text-xs text-[#C7CCD3]">{t("Share only while on this transport. Web tracking requires an open page and stops when the browser suspends GPS.","Comparta solo durante este transporte. Mantenga la página abierta; el navegador puede suspender GPS.")}</p>
    {notice&&<p role="status" className="mt-2 text-xs text-emerald-300">{notice}</p>}{error&&<p role="alert" className="mt-2 text-xs text-red-300">{error}</p>}
  </div>;
}
type RoadState={road?:PlannedRoad;error?:string;signature:string};
export function TrackingCenter({user,lang,onMessages,initialKey}:{user:User;lang:Lang;onMessages?:(key:string)=>void;initialKey?:string}) {
  const t=(en:string,es:string)=>lang==="es"?es:en;
  const query=useTracking(user),rows=query.data?.rows??[];
  const [selected,setSelected]=useState(initialKey??""),[search,setSearch]=useState(""),[roads,setRoads]=useState<Record<string,RoadState>>({});
  const visible=rows.filter(r=>[r.reference,r.vehicle,place(r.pickup),place(r.delivery)].join(" ").toLowerCase().includes(search.toLowerCase()));
  const focused=visible.find(r=>r.key===selected)??visible[0];
  const roadSignature=focused?JSON.stringify([focused.pickup,focused.delivery]):"";
  const rk=focused?.key??"";
  useEffect(()=>{
    if(!focused)return;const key=focused.key;
    if(!stopUsable(focused.pickup)||!stopUsable(focused.delivery))return;
    let active=true;
    void requestPlannedRoad(focused.pickup,focused.delivery).then(road=>{if(active)setRoads(prev=>({...prev,[key]:{road,signature:roadSignature}}));}).catch(e=>{if(active)setRoads(prev=>({...prev,[key]:{error:roadIssue(e),signature:roadSignature}}))});
    return()=>{active=false};
  },[rk,roadSignature]);
  const mapped=visible.map(row=>{const st=roads[row.key],sig=JSON.stringify([row.pickup,row.delivery]);return{row,road:st?.signature===sig?st.road:undefined}});
  // Reuse real road projection only with fresh device GPS after pickup.
  const info=focused&&roads[focused.key]?.signature===roadSignature?roads[focused.key]:undefined;
  const fix=focused?.fix, motion=focused?statusOf(focused):"off";
  const pct=focused&&fix&&info?.road&&["moving","stopped","unknown"].includes(motion)&&transportMoving(focused)?roadProgress(info.road.points,[fix.lat,fix.lng]):undefined;
  return <section className="mt-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="flex items-center gap-2 text-[30px] font-bold"><Radio className="size-7 text-hd-gold-hi"/>{t("Tracking Center","Centro de seguimiento")}</h1><p className="text-sm text-[#C7CCD3]">{t("Actual driver GPS and verified road routes","GPS real y rutas de carretera verificadas")}</p></div><button type="button" className={action} onClick={()=>void query.refetch()}><RefreshCw className="size-4"/>{t("Refresh","Actualizar")}</button></div>
    {query.isError&&<p role="alert" className="my-3 rounded-lg border border-red-500/30 p-3 text-red-300">{query.error.message}</p>}
    <div className="my-4 grid grid-cols-2 gap-2 md:grid-cols-4">{[[t("Active transports","Transportes activos"),rows.length],[t("Live GPS","GPS en vivo"),rows.filter(r=>["moving","stopped","unknown"].includes(statusOf(r))).length],[t("Stale GPS","GPS desactualizado"),rows.filter(r=>statusOf(r)==="stale").length],[t("Not tracking","Sin rastreo"),rows.filter(r=>["off","waiting"].includes(statusOf(r))).length]].map(([label,value])=><div className={card} key={label}><p className="text-xs text-[#C7CCD3]">{label}</p><p className="mt-1 text-2xl font-bold text-hd-gold-hi">{value}</p></div>)}</div>
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_325px]">
      <TrackingMap items={mapped} selected={focused?.key??""} onSelect={setSelected} lang={lang}/>
      <div className={card}>
        <h2 className="font-bold">{t("Active transports","Transportes activos")}</h2>
        <input aria-label={t("Search transports","Buscar transportes")} value={search} onChange={e=>setSearch(e.target.value)} className="my-3 w-full rounded-lg border border-white/15 bg-[#1B222E] px-3 py-2 text-sm" placeholder={t("Reference, vehicle, city","Referencia, vehículo, ciudad")}/>
        <div className="max-h-[430px] space-y-2 overflow-auto">{visible.map(row=><button type="button" key={row.key} onClick={()=>setSelected(row.key)} className={"w-full rounded-lg border p-3 text-left "+(row.key===focused?.key?"border-hd-gold bg-hd-gold/10":"border-white/10")}><p className="text-xs text-hd-gold-hi">{row.reference} · {labels[statusOf(row)][lang==="es"?1:0]}</p><p className="font-semibold">{row.vehicle||row.reference}</p><p className="text-xs text-[#C7CCD3]">{place(row.pickup)} → {place(row.delivery)}</p></button>)}</div>
        {!visible.length&&<p className="p-3 text-sm text-[#C7CCD3]">{query.isPending?t("Loading transports…","Cargando…"):t("No active transports to track.","No hay transportes activos.")}</p>}
      </div>
    </div>
    {focused&&<div className={"mt-4 "+card}>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs text-hd-gold-hi">{focused.reference} · {focused.status.replaceAll("_"," ")}</p><h2 className="mt-1 text-xl font-bold">{focused.vehicle||focused.reference}</h2></div>{onMessages&&focused.canMessage&&<button type="button" className={action} onClick={()=>onMessages(focused.key)}>{t("Message driver","Mensaje al conductor")}</button>}</div>
      <p className="mt-2 flex items-center gap-2 text-sm text-[#C7CCD3]"><MapPin className="size-4"/>{place(focused.pickup)} → {place(focused.delivery)}</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-3"><div><p className="text-xs text-[#C7CCD3]">{t("GPS status","Estado GPS")}</p><p className="font-bold">{labels[motion][lang==="es"?1:0]}</p></div><div><p className="text-xs text-[#C7CCD3]">{t("Last fix","Última posición")}</p><p>{fix?new Date(fix.timestampMs).toLocaleString():"—"}</p></div><div><p className="text-xs text-[#C7CCD3]">{t("Speed","Velocidad")}</p><p>{fix&&fix.speedMph!==undefined&&motion!=="stale"?Math.round(fix.speedMph)+" mph":"—"}</p></div></div>
      <div className="mt-3"><p className="text-xs text-[#C7CCD3]">{t("Road progress","Progreso en carretera")}</p>{pct===undefined?<p className="text-sm">{t("Awaiting fresh GPS on the planned road.","Esperando GPS reciente en la ruta.")}</p>:<><p className="font-bold">{pct}%</p><div className="mt-1 h-2 rounded-full bg-white/10"><div className="h-full rounded-full bg-emerald-400" style={{width:pct+"%"}}/></div></>}</div>
      {info?.road?.cityLevel&&<p className="mt-2 text-xs text-amber-300">{t("Planned road uses city-level stop estimates.","La ruta usa estimaciones de ciudad.")}</p>}
      {info?.error&&<p className="mt-2 text-xs text-amber-300">{info.error}</p>}
      {focused.canShare&&<ShareLocation key={focused.key} user={user} row={focused} lang={lang}/>}
    </div>}
  </section>;
}
export function DriverTracking({user,lang="en"}:{user:User;lang?:Lang}) {
  const query=useTracking(user);
  const rows=(query.data?.rows??[]).filter(r=>r.canShare);
  return <section className={"mt-4 "+card}><div className="flex items-center gap-2"><Truck className="size-5 text-hd-gold-hi"/><h2 className="font-bold">Live location sharing</h2></div>
    {query.isError&&<p role="alert" className="mt-2 text-xs text-red-300">{query.error.message}</p>}
    {rows.map(row=><div key={row.key} className="mt-3 rounded-lg border border-white/10 p-3"><p className="font-semibold">{row.reference} · {row.vehicle}</p><p className="text-xs text-[#C7CCD3]">{place(row.pickup)} → {place(row.delivery)}</p><ShareLocation row={row} user={user} lang={lang}/></div>)}
    {!rows.length&&!query.isPending&&<p className="mt-2 text-sm text-[#C7CCD3]">No assigned transport ready for location sharing.</p>}
  </section>;
}
