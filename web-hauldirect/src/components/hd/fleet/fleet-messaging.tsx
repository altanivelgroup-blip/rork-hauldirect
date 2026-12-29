import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { MessageSquare, RefreshCw, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { Card, GoldButton } from "@/components/hd/brand";
import { SelectInput } from "@/components/hd/fields";
import { operatorFetch } from "@/components/hd/operator-shell";
import type { FleetSnapshot } from "@/lib/fleet";
import { OWNER_DRIVER } from "@/lib/fleet";
import type { FleetConversation, FleetMessage } from "@/lib/fleet-messaging";
import { MESSAGE_MAX_LENGTH, normalizeMessage } from "@/lib/fleet-messaging";
import type { Lang } from "@/lib/fleet-i18n";
import { workspaceLabel } from "@/lib/transport-workspace";
import { previewMessage } from "@/lib/builder-drivers";
export type PreviewMessages=Record<string,FleetMessage[]>;

export function FleetMessaging({data,lang,user,preview,previewMessages,onPreviewMessages,loadId:requestedLoad}:{data:FleetSnapshot;lang:Lang;user?:User;preview?:boolean;previewMessages:PreviewMessages;onPreviewMessages:(update:(old:PreviewMessages)=>PreviewMessages)=>void;loadId?:string}) {
  const w=(en:string,es:string)=>workspaceLabel(lang,en,es);
  const [id,setId]=useState(requestedLoad||"");
  useEffect(()=>{if(requestedLoad)setId(requestedLoad);},[requestedLoad]);
  const load=data.loads.find(l=>l.id===id)||data.loads[0];
  const currentId=load?.id||"",driverId=load?.driverId||"";
  const key=["fleet-messages",user?.uid,currentId,driverId];
  const threadKey=JSON.stringify([currentId,driverId]);
  const query=useQuery({queryKey:key,enabled:Boolean(!preview&&user&&currentId&&driverId),queryFn:()=>{if(!user||preview)throw new Error("No connected user.");return operatorFetch<FleetConversation>(user,"/api/fleet/messages?loadId="+encodeURIComponent(currentId));},refetchInterval:preview?false:8000,retry:1});
  const client=useQueryClient();
  const [draft,setDraft]=useState("");
  const [error,setError]=useState("");
  const [sending,setSending]=useState(false);
  const [pending,setPending]=useState<{id:string;text:string;thread:string}|null>(null);
  useEffect(()=>{setDraft("");setError("");setPending(null);},[threadKey]);
  const notes=driverId===OWNER_DRIVER;
  const messages=preview ? previewMessages[threadKey]||[] : query.data?.driverId===driverId ? query.data.messages : [];
  async function send() {
    if(sending||!currentId||!driverId)return;
    let text:string;try{text=normalizeMessage(draft);}catch(e){setError((e as Error).message);return;}
    const messageId=pending?.text===text&&pending.thread===threadKey?pending.id:crypto.randomUUID();
    setPending({id:messageId,text,thread:threadKey});setSending(true);setError("");
    try {
      if(preview) {
        const message=previewMessage(data,currentId,messageId,text);
        onPreviewMessages(old=>({...old,[threadKey]:[...(old[threadKey]||[]),message]}));
      } else {
        if(!user)throw new Error("Sign in to send messages.");
        const result=await operatorFetch<FleetConversation>(user,"/api/fleet/messages",{method:"POST",body:JSON.stringify({loadId:currentId,driverId,messageId,text})});
        if(result.driverId!==driverId)throw new Error("Assignment changed. Refresh the shipment.");
        client.setQueryData(key,result);
      }
      setDraft("");setPending(null);
    }catch(e){setError(e instanceof Error?e.message:w("Couldn't send message.","No se pudo enviar."));}
    finally {setSending(false);}
  }
  return <Card className="mt-4 space-y-3 rounded-2xl p-4 sm:p-5">
    <h2 className="flex items-center gap-2 text-lg font-bold"><MessageSquare className="size-5 text-hd-gold-hi"/>{w("Shipment conversations","Conversaciones de envíos")}</h2>
    {!load?<p className="rounded-xl bg-[#0F1A2B] p-4 text-sm text-[#C7CCD3]">{w("Create or assign a shipment to start a conversation.","Crea o asigna un envío para iniciar una conversación.")}</p>:<>
      <label className="block text-xs font-semibold text-[#C7CCD3]" htmlFor="message-load">{w("Shipment","Envío")}</label>
      <SelectInput className="h-12 rounded-lg text-base" disabled={sending} id="message-load" value={load.id} onChange={e=>setId(e.target.value)}>{data.loads.map(l=><option key={l.id} value={l.id}>{l.reference} · {l.originCity} → {l.destCity}</option>)}</SelectInput>
      <div className="flex items-center justify-between gap-2"><div><p className="font-semibold">{notes?w("Private owner notes","Notas privadas"):w("Dispatch & assigned driver","Despacho y conductor asignado")}</p><p className="text-xs text-[#C7CCD3]">{preview?w("Local test session — nothing is transmitted.","Prueba local — no se transmite nada."):notes?w("Only fleet operators see these notes.","Solo los operadores ven estas notas."):w("Only fleet operators and the currently assigned driver can view this thread.","Solo operadores y el conductor asignado ven esta conversación.")}</p></div>{!preview&&<button type="button" aria-label={w("Refresh messages","Actualizar mensajes")} className="grid size-11 shrink-0 place-items-center rounded-lg border border-hd-gold/25" onClick={()=>void query.refetch()} disabled={!driverId||query.isFetching}><RefreshCw className="size-4"/></button>}</div>
      <div role="log" aria-live="polite" aria-label={w("Shipment messages","Mensajes del envío")} className="flex min-h-40 max-h-[48dvh] flex-col gap-3 overflow-y-auto rounded-xl bg-[#0F1A2B] p-3">
        {!preview&&query.isPending&&driverId?<p className="text-sm text-[#C7CCD3]">{w("Loading messages…","Cargando mensajes…")}</p>:null}
        {!preview&&query.isError?<p role="alert" className="text-red-300 text-sm">{query.error.message}</p>:null}
        {messages.length===0&&!query.isError&&(preview||!query.isPending)&&<p className="m-auto text-sm text-[#C7CCD3]">{w("No messages yet.","Sin mensajes todavía.")}</p>}
        {messages.map(m=><div key={m.id} className={`max-w-[90%] rounded-xl p-3 text-sm sm:max-w-[75%] ${m.sender===data.me.role?"self-end bg-hd-gold/15 border border-hd-gold/30":"self-start bg-[#1C2532]"}`}><div className="mb-1 flex flex-wrap gap-x-2 text-xs text-[#C7CCD3]"><span className="font-semibold">{m.senderName}</span><time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleTimeString(lang==="es"?"es-US":"en-US",{hour:"numeric",minute:"2-digit"})}</time></div><p className="whitespace-pre-wrap break-words">{m.text}</p></div>)}
      </div>
      <form className="space-y-2" onSubmit={e=>{e.preventDefault();void send();}}><label htmlFor="message-text" className="sr-only">{w("Write message","Escribir mensaje")}</label><textarea id="message-text" rows={2} className="min-h-16 w-full rounded-xl border border-hd-gold/30 bg-[#141A24] p-3 text-base" value={draft} maxLength={MESSAGE_MAX_LENGTH} disabled={!driverId||sending} onChange={e=>setDraft(e.target.value)} placeholder={notes?w("Add a private dispatch note…","Añadir nota privada…"):data.me.role==="driver"?w("Message dispatch…","Mensaje a despacho…"):w("Message your assigned driver…","Mensaje a tu conductor…")}/><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-[#C7CCD3]">{draft.length}/{MESSAGE_MAX_LENGTH} · {w("Recent 100 messages","Últimos 100 mensajes")}</span><GoldButton className="h-12 w-auto rounded-lg px-5 text-sm" type="submit" disabled={!draft.trim()||!driverId||(!preview&&(query.isError||query.isPending||query.data?.driverId!==driverId))} loading={sending}><Send className="size-4"/>{notes?w("Save note","Guardar nota"):w("Send message","Enviar mensaje")}</GoldButton></div></form>
      {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}
      <p className="text-xs text-[#C7CCD3]">{w(data.me.role==="driver"?"SMS and push notifications are not connected here.":"Customer QR requests are separate below. Customer chat, SMS and push notifications are not connected here.","Las solicitudes QR están abajo. Chat de clientes, SMS y notificaciones no están conectados aquí.")}</p>
    </>}
  </Card>;
}
