import {useEffect,useRef,useState} from "react";
import type {User} from "firebase/auth";
import {Card,Wordmark} from "@/components/hd/brand";
import {operatorFetch} from "@/components/hd/operator-shell";
import type {Phase5Assignment} from "@/lib/driver-phase5";
import {decodeDispatcherList,decodeDispatcherThread,dispatchGps,DispatchOperationGate,type DispatchView,type DispatchOperation} from "@/lib/phase5-dispatch";

const api="/api/driver/phase5";
type Fetcher=(user:User,path:string,init?:RequestInit)=>Promise<unknown>;
export function OperatorChannel({user,request=operatorFetch}:{user:User;request?:Fetcher}){
  const [lang,setLang]=useState<"en"|"es">("en"),w=(en:string,es:string)=>lang==="es"?es:en;
  const [items,setItems]=useState<Phase5Assignment[]>([]),[id,setId]=useState(""),[view,setView]=useState<DispatchView|null>(null);
  const [text,setText]=useState(""),[error,setError]=useState(false),[sending,setSending]=useState(false),[syncing,setSyncing]=useState(false);
  const [ready,setReady]=useState(false),[clock,setClock]=useState(()=>performance.now());
  const thread=view?.thread;
  const pending=useRef<{id:string;text:string;load:string;driver:string}|null>(null),epoch=useRef(0),gate=useRef(new DispatchOperationGate()),currentDriver=useRef(""),refreshNow=useRef<()=>void>(()=>{});
  function cancel(){gate.current.cancel();}
  function begin(kind:DispatchOperation["kind"]){return gate.current.begin(kind);}
  function end(op:DispatchOperation){if(gate.current.finish(op)){setSyncing(false);setSending(false);}}
  function clearThread(){setView(null);currentDriver.current="";setText("");pending.current=null;}
  function select(value:string){epoch.current++;cancel();setSyncing(false);clearThread();setError(false);setId(value);}
  useEffect(()=>{const timer=setInterval(()=>setClock(performance.now()),500);return()=>clearInterval(timer);},[]);
  useEffect(()=>{
    const generation=++epoch.current;
    const valid=(op:DispatchOperation)=>epoch.current===generation&&gate.current.accepts(op)&&document.visibilityState==="visible";
    async function refresh(){
      if(document.visibilityState!=="visible"||gate.current.current)return;
      const op=begin("poll");setSyncing(true);
      try{
        const options={cache:"no-store" as const,redirect:"error" as const,signal:op.controller.signal};
        const list=decodeDispatcherList(await request(user,api,options));
        if(!valid(op))return;
        setItems(list);setReady(true);
        const selected=list.find(a=>a.id===id);
        if(!selected){clearThread();if(id)setId("");setError(false);return;}
        if(currentDriver.current&&currentDriver.current!==selected.driverId)clearThread();
        const started=performance.now(),raw=await request(user,api+"?id="+encodeURIComponent(id),options);
        if(!valid(op))return;
        const next=decodeDispatcherThread(raw,selected,started,performance.now());
        currentDriver.current=next.thread.assignment.driverId;setView(next);setClock(performance.now());setError(false);
      }catch{if(epoch.current===generation&&gate.current.current===op&&document.visibilityState==="visible"){setView(null);setItems([]);setError(true);setReady(false);}}
      finally{end(op);}
    }
    function visible(){
      if(document.visibilityState==="visible"){void refresh();return;}
      // Abort both polls and sends; a late result must never expose a stale thread.
      cancel();setSyncing(false);setSending(false);clearThread();setItems([]);setReady(false);
    }
    refreshNow.current=()=>void refresh();
    void refresh();
    const timer=setInterval(()=>void refresh(),8000);document.addEventListener("visibilitychange",visible);
    return()=>{epoch.current++;refreshNow.current=()=>{};cancel();clearInterval(timer);document.removeEventListener("visibilitychange",visible);};
  },[user,id,request]);
  async function send(){
    if(!thread||sending||gate.current.current?.kind==="send"||document.visibilityState!=="visible"||!text.trim())return;
    // User action takes priority over a background poll. Guard against its
    // late response/finally clearing the newer operation.
    cancel();setSyncing(false);
    const op=begin("send"),current=thread.assignment,generation=epoch.current,value=text.trim(),old=pending.current;
    const msg=old?.text===value&&old.load===current.id&&old.driver===current.driverId?old:{id:crypto.randomUUID(),text:value,load:current.id,driver:current.driverId};
    pending.current=msg;setSending(true);setError(false);
    try{
      const started=performance.now(),raw=await request(user,api,{method:"POST",cache:"no-store",redirect:"error",signal:op.controller.signal,body:JSON.stringify({action:"message",id:current.id,driverId:current.driverId,messageId:msg.id,text:value})});
      if(epoch.current!==generation||gate.current.current!==op||document.visibilityState!=="visible"||op.controller.signal.aborted)return;
      const next=decodeDispatcherThread(raw,current,started,performance.now());
      currentDriver.current=next.thread.assignment.driverId;setView(next);setClock(performance.now());setText("");pending.current=null;
    }catch{if(epoch.current===generation&&gate.current.current===op&&document.visibilityState==="visible"){setView(null);setError(true);}}
    finally{end(op);}
  }
  const gps=dispatchGps(view,clock);
  return <div className="mx-auto max-w-4xl space-y-4 p-5 sm:p-8">
    <div className="flex flex-wrap items-center justify-between gap-3"><Wordmark size="md"/><button className="rounded-lg border px-3 py-2" onClick={()=>setLang(lang==="en"?"es":"en")}>{lang==="en"?"Español":"English"}</button></div>
    <h1 className="text-3xl font-bold">{w("Dispatch communications","Comunicaciones de despacho")}</h1>
    <p className="text-sm text-amber-300">{w("Phase 5 · designated test shipments only. No public tracking.","Fase 5 · solo envíos de prueba designados. Sin rastreo público.")}</p>
    <Card className="space-y-3 p-5"><label className="block font-semibold" htmlFor="test-shipment">{w("Assigned test shipment","Envío de prueba asignado")}</label>
    <select id="test-shipment" className="w-full rounded-lg border border-hd-gold/30 bg-[#141A24] p-3" value={id} disabled={sending||!ready} onChange={e=>{select(e.target.value);}}><option value="">{w("Select shipment","Seleccionar envío")}</option>{items.map(a=><option key={a.id} value={a.id}>{a.reference} · {a.driverName}</option>)}</select>
    <button type="button" className="rounded-lg border border-hd-gold/30 px-3 py-2 text-sm" onClick={()=>refreshNow.current()} disabled={syncing||sending}>{w("Refresh test channel","Actualizar canal de prueba")}</button>
    {syncing&&ready&&<p className="text-xs text-slate-300" role="status">{w("Refreshing connection…","Actualizando conexión…")}</p>}
    {!ready&&!error&&<p>{w("Checking authorized test assignments…","Verificando asignaciones autorizadas…")}</p>}
    {ready&&!items.length&&<p>{w("No eligible test shipments.","No hay envíos de prueba elegibles.")}</p>}
    {error&&<p role="alert" className="text-red-300">{w("Access or connection could not be verified. Waiting for refresh.","No se pudo verificar el acceso o la conexión. Esperando actualización.")}</p>}
    </Card>
    {thread&&<div className="grid gap-4 md:grid-cols-[1.5fr_1fr]">
      <Card className="space-y-3 p-5"><h2 className="text-xl font-bold">{w("Driver messages","Mensajes del conductor")}</h2><p className="text-sm">{thread.assignment.driverName} · {thread.assignment.reference}</p>
      <div role="log" className="flex max-h-96 min-h-44 flex-col gap-2 overflow-auto rounded-xl bg-[#0F1A2B] p-3">{thread.messages.length===0&&<p className="text-sm">{w("No messages yet.","Sin mensajes todavía.")}</p>}{thread.messages.map(m=><div key={m.id} className={"max-w-[90%] rounded-lg p-3 "+(m.sender==="dispatch"?"self-end bg-hd-gold/15":"self-start bg-[#1C2532]")}><div className="text-xs text-slate-300">{m.sender==="dispatch"?w("Dispatch","Despacho"):w("Driver","Conductor")} · {new Date(m.at).toLocaleTimeString()}</div><p className="whitespace-pre-wrap break-words">{m.text}</p></div>)}</div>
      <form onSubmit={e=>{e.preventDefault();void send();}} className="space-y-2"><textarea aria-label={w("Message","Mensaje")} className="w-full rounded-lg border border-hd-gold/30 bg-[#141A24] p-3" maxLength={1000} value={text} onChange={e=>setText(e.target.value)} disabled={sending}/><button className="rounded-lg bg-gold px-4 py-3 font-bold text-black disabled:opacity-50" type="submit" disabled={!text.trim()||sending}>{sending?w("Sending…","Enviando…"):w("Send message","Enviar mensaje")}</button></form></Card>
      <Card className="space-y-3 p-5"><h2 className="text-xl font-bold">{w("Driver GPS","GPS del conductor")}</h2>
      <p className={gps?.state==="live"?"text-green-300":"text-amber-300"}>{gps?.state==="live"?w("Recent GPS fix","Ubicación GPS reciente"):gps?.state==="stale"?w("Location expired","Ubicación caducada"):gps?.state==="locked"?w("Tracking not available at this stage","Seguimiento no disponible en esta etapa"):w("Driver is not sharing","El conductor no comparte ubicación")}</p>
      {gps?.fix&&<dl className="space-y-2 text-sm"><dt>{w("Latitude / longitude","Latitud / longitud")}</dt><dd className="font-mono text-lg">{gps.fix.latitude.toFixed(5)}, {gps.fix.longitude.toFixed(5)}</dd><dt>{w("Estimated accuracy","Precisión estimada")}</dt><dd>±{Math.round(gps.fix.accuracy)} m</dd><dt>{w("Received","Recibido")}</dt><dd>{new Date(gps.fix.receivedAt).toLocaleTimeString()}</dd></dl>}
      <p className="text-xs text-slate-300">{w("Foreground opt-in only. Coordinates expire after 90 seconds; no route or location history.","Solo con consentimiento en primer plano. Las coordenadas caducan a los 90 segundos; sin historial de rutas ni ubicaciones.")}</p></Card>
    </div>}
  </div>;
}
