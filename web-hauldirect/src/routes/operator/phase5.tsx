import { createFileRoute, Link } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import type {User} from "firebase/auth";
import { Card, Wordmark } from "@/components/hd/brand";
import { OperatorBackdrop, operatorFetch, useOperatorSession } from "@/components/hd/operator-shell";
import type { Phase5List,Phase5Thread,Phase5Assignment } from "@/lib/driver-phase5";

const loadPilot=createServerFn({method:"GET"}).handler(async()=>{
  const {phase5Settings}=await import("@/server/driver-phase5");
  if(!phase5Settings(process.env))return null;
  const {publicConfig}=await import("@/server/firebase");
  return publicConfig().firebase;
});
export const Route=createFileRoute("/operator/phase5")({
  loader:()=>loadPilot(),
  head:()=>({meta:[{title:"Phase 5 test channel · HaulDirect"},{name:"robots",content:"noindex,nofollow"}]}),
  component:Phase5Page,
});
const api="/api/driver/phase5";
function OperatorChannel({user}:{user:User}){
  const [lang,setLang]=useState<"en"|"es">("en"),w=(en:string,es:string)=>lang==="es"?es:en;
  const [items,setItems]=useState<Phase5Assignment[]>([]),[id,setId]=useState(""),[thread,setThread]=useState<Phase5Thread|null>(null);
  const [text,setText]=useState(""),[error,setError]=useState(false),[sending,setSending]=useState(false);
  const [ready,setReady]=useState(false),[clock,setClock]=useState(Date.now());
  useEffect(()=>{const timer=setInterval(()=>setClock(Date.now()),1000);return()=>clearInterval(timer);},[]);
  const pending=useRef<{id:string;text:string;load:string;driver:string}|null>(null),epoch=useRef(0),inFlight=useRef(false);
  useEffect(()=>{
    const generation=++epoch.current;let alive=true;
    const abort=new AbortController();
    async function refresh(){
      if(document.visibilityState!=="visible"||inFlight.current)return;
      inFlight.current=true;
      try{
        const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(12_000)]);
        const list=await operatorFetch<Phase5List>(user,api,{cache:"no-store",redirect:"error",signal});
        if(!alive||epoch.current!==generation||document.visibilityState!=="visible")return;
        if(list.role!=="dispatch"||list.mode!=="phase5_comms_pilot")throw Error();
        setItems(list.assignments);setReady(true);
        const selected=list.assignments.find(a=>a.id===id);
        if(!selected){setThread(null);if(id)setId("");setError(false);return;}
        const next=await operatorFetch<Phase5Thread>(user,api+"?id="+encodeURIComponent(id),{cache:"no-store",redirect:"error",signal});
        if(!alive||epoch.current!==generation||document.visibilityState!=="visible")return;
        if(next.role!=="dispatch"||next.assignment.id!==id||next.assignment.driverId!==selected.driverId)throw Error();
        setThread(next);setError(false);
      }catch{if(alive&&epoch.current===generation){setThread(null);setItems([]);setError(true);setReady(false);}}
      finally{inFlight.current=false;}
    }
    function visible(){if(document.visibilityState==="visible")void refresh();else{setThread(null);setText("");pending.current=null;}}
    void refresh();const interval=setInterval(()=>void refresh(),8000);document.addEventListener("visibilitychange",visible);
    return()=>{alive=false;abort.abort();clearInterval(interval);document.removeEventListener("visibilitychange",visible);};
  },[user,id]);
  async function send(){
    if(!thread||sending||inFlight.current||!text.trim())return;
    const current=thread.assignment,generation=epoch.current,value=text.trim(),old=pending.current;
    const msg=old?.text===value&&old.load===current.id&&old.driver===current.driverId?old:{id:crypto.randomUUID(),text:value,load:current.id,driver:current.driverId};
    pending.current=msg;setSending(true);inFlight.current=true;setError(false);
    try{
      const result=await operatorFetch<Phase5Thread>(user,api,{method:"POST",cache:"no-store",redirect:"error",body:JSON.stringify({action:"message",id:current.id,driverId:current.driverId,messageId:msg.id,text:value})});
      if(epoch.current!==generation||document.visibilityState!=="visible")return;
      if(result.role!=="dispatch"||result.assignment.id!==current.id||result.assignment.driverId!==current.driverId)throw Error();
      setThread(result);setText("");pending.current=null;
    }catch{if(epoch.current===generation){setThread(null);setError(true);}}
    finally{inFlight.current=false;setSending(false);}
  }
  const gps=thread?.gps.fix&&clock-thread.gps.fix.receivedAt>=90_000?{state:"stale",fix:null}:thread?.gps;
  return <div className="mx-auto max-w-4xl space-y-4 p-5 sm:p-8">
    <div className="flex flex-wrap items-center justify-between gap-3"><Wordmark size="md"/><button className="rounded-lg border px-3 py-2" onClick={()=>setLang(lang==="en"?"es":"en")}>{lang==="en"?"Español":"English"}</button></div>
    <h1 className="text-3xl font-bold">{w("Dispatch communications","Comunicaciones de despacho")}</h1>
    <p className="text-sm text-amber-300">{w("Phase 5 · designated test shipments only. No public tracking.","Fase 5 · solo envíos de prueba designados. Sin rastreo público.")}</p>
    <Card className="space-y-3 p-5"><label className="block font-semibold" htmlFor="test-shipment">{w("Assigned test shipment","Envío de prueba asignado")}</label>
    <select id="test-shipment" className="w-full rounded-lg border border-hd-gold/30 bg-[#141A24] p-3" value={id} disabled={sending||!ready} onChange={e=>{setId(e.target.value);setThread(null);setText("");pending.current=null;}}><option value="">{w("Select shipment","Seleccionar envío")}</option>{items.map(a=><option key={a.id} value={a.id}>{a.reference} · {a.driverName}</option>)}</select>
    {!ready&&!error&&<p>{w("Checking authorized test assignments…","Verificando asignaciones autorizadas…")}</p>}
    {ready&&!items.length&&<p>{w("No eligible test shipments.","No hay envíos de prueba elegibles.")}</p>}
    {error&&<p role="alert" className="text-red-300">{w("Access or connection could not be verified. Waiting for refresh.","No se pudo verificar el acceso o la conexión. Esperando actualización.")}</p>}
    </Card>
    {thread&&<div className="grid gap-4 md:grid-cols-[1.5fr_1fr]">
      <Card className="space-y-3 p-5"><h2 className="text-xl font-bold">{w("Driver messages","Mensajes del conductor")}</h2><p className="text-sm">{thread.assignment.driverName} · {thread.assignment.reference}</p>
      <div role="log" className="flex max-h-96 min-h-44 flex-col gap-2 overflow-auto rounded-xl bg-[#0F1A2B] p-3">{thread.messages.length===0&&<p className="text-sm">{w("No messages yet.","Sin mensajes todavía.")}</p>}{thread.messages.map(m=><div key={m.id} className={"max-w-[90%] rounded-lg p-3 "+(m.sender==="dispatch"?"self-end bg-hd-gold/15":"self-start bg-[#1C2532]")}><div className="text-xs text-slate-300">{m.sender==="dispatch"?w("Dispatch","Despacho"):w("Driver","Conductor")} · {new Date(m.at).toLocaleTimeString()}</div><p className="whitespace-pre-wrap break-words">{m.text}</p></div>)}</div>
      <form onSubmit={e=>{e.preventDefault();void send();}} className="space-y-2"><textarea aria-label={w("Message","Mensaje")} className="w-full rounded-lg border border-hd-gold/30 bg-[#141A24] p-3" maxLength={1000} value={text} onChange={e=>setText(e.target.value)} disabled={sending}/><button className="rounded-lg bg-gold px-4 py-3 font-bold text-black disabled:opacity-50" type="submit" disabled={!text.trim()||sending}>{w("Send message","Enviar mensaje")}</button></form></Card>
      <Card className="space-y-3 p-5"><h2 className="text-xl font-bold">{w("Driver GPS","GPS del conductor")}</h2>
      <p className={gps?.state==="live"?"text-green-300":"text-amber-300"}>{gps?.state==="live"?w("Recent GPS fix","Ubicación GPS reciente"):gps?.state==="stale"?w("Location expired","Ubicación caducada"):gps?.state==="locked"?w("Tracking not available at this stage","Seguimiento no disponible en esta etapa"):w("Driver is not sharing","El conductor no comparte ubicación")}</p>
      {gps?.fix&&<dl className="space-y-2 text-sm"><dt>{w("Latitude / longitude","Latitud / longitud")}</dt><dd className="font-mono text-lg">{gps.fix.latitude.toFixed(5)}, {gps.fix.longitude.toFixed(5)}</dd><dt>{w("Estimated accuracy","Precisión estimada")}</dt><dd>±{Math.round(gps.fix.accuracy)} m</dd><dt>{w("Received","Recibido")}</dt><dd>{new Date(gps.fix.receivedAt).toLocaleTimeString()}</dd></dl>}
      <p className="text-xs text-slate-300">{w("Foreground opt-in only. Coordinates expire after 90 seconds; no route or location history.","Solo con consentimiento en primer plano. Las coordenadas caducan a los 90 segundos; sin historial de rutas ni ubicaciones.")}</p></Card>
    </div>}
    <Link to="/dashboard" className="text-sm text-hd-gold-hi">{w("Back to dispatch dashboard","Volver al panel de despacho")}</Link>
  </div>;
}
function Phase5Page(){
  const firebase=Route.useLoaderData();
  const {session}=useOperatorSession(firebase);
  return <OperatorBackdrop><div className="min-h-dvh">
    {!firebase?<div className="mx-auto max-w-md p-8"><Wordmark size="md"/><h1 className="mt-5 text-2xl font-bold">Phase 5 test channel unavailable</h1><p className="mt-2 text-sm">This preview is not configured for the designated test channel.</p><Link to="/dashboard" className="mt-4 block text-hd-gold-hi">Back to dashboard</Link></div>:
    session.status==="operator"?<OperatorChannel key={session.user.uid} user={session.user}/>:<div className="mx-auto max-w-md p-8"><h1 className="text-2xl font-bold">Authorized test operator only</h1><Link to="/operator/sign-in" className="mt-4 block text-hd-gold-hi">Operator sign in</Link></div>}
  </div></OperatorBackdrop>;
}
