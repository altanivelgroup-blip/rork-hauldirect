import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { MessageSquare, Send, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { operatorFetch } from "@/components/hd/operator-shell";
import type { Conversation, MessageSnapshot, MessageThread } from "@/lib/tracking/messages";
import { messageRoleMatches, messageIsOutgoing } from "@/lib/tracking/messages";
import type { Lang } from "@/lib/fleet-i18n";

const url="/api/fleet/messages";
const card="rounded-xl border border-hd-gold/25 bg-[#141A24] p-4";
export function MessageCenter({user,lang="en",initialKey,expectedRole}:{user:User;lang?:Lang;initialKey?:string;expectedRole?:"owner"|"driver"}) {
  const t=(en:string,es:string)=>lang==="es"?es:en;
  const client=useQueryClient(),key=["shipment-messages",user.uid];
  const listing=useQuery({queryKey:key,queryFn:()=>operatorFetch<MessageSnapshot>(user,url),refetchInterval:10000,retry:1});
  const [selected,setSelected]=useState(initialKey??""),[search,setSearch]=useState(""),[draft,setDraft]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const nonce=useRef<{body:string;id:string;key:string}|null>(null),marked=useRef("");
  const rows=expectedRole&&listing.data?.role!==expectedRole?[]:listing.data?.conversations??[],visible=rows.filter(row=>[row.reference,row.vehicle,row.driver,row.lastMessage].join(" ").toLowerCase().includes(search.toLowerCase()));
  const focus=visible.find(r=>r.key===selected)??visible[0];
  const threadKey=["shipment-thread",user.uid,focus?.key??"",focus?.driverId??""];
  const thread=useQuery({queryKey:threadKey,queryFn:()=>operatorFetch<MessageThread>(user,url+"?"+new URLSearchParams({source:focus!.source,id:focus!.id,expectedDriverId:focus!.driverId})),enabled:!!focus,refetchInterval:5000,retry:1});
  const role=listing.data?.role, roleMatches=messageRoleMatches(listing.data,thread.data)&&(!expectedRole||role===expectedRole), last=thread.data?.messages.at(-1)?.at??"";
  const target=(r:Conversation)=>({source:r.source,id:r.id,expectedDriverId:r.driverId});
  const scope=focus?focus.key+":"+focus.driverId:"";
  useEffect(()=>{if(initialKey)setSelected(initialKey)},[initialKey]);
  useEffect(()=>{setDraft("");setError("");nonce.current=null;},[scope]);
  useEffect(()=>{
    if(!focus||!roleMatches||!last||!thread.data?.conversation.unread)return;
    const mark=scope+last;if(marked.current===mark)return;marked.current=mark;
    void operatorFetch(user,url,{method:"POST",body:JSON.stringify({...target(focus),action:"read",seenAt:last})}).then(()=>client.invalidateQueries({queryKey:key})).catch(()=>{marked.current=""});
  },[scope,last,roleMatches,thread.data?.conversation.unread]);
  async function send(){
    if(!focus||!roleMatches||focus.closed||!draft.trim()||busy||thread.isError||thread.data?.conversation.driverId!==focus.driverId)return;
    const body=draft.trim(),row=focus;setBusy(true);setError("");
    if(!nonce.current||nonce.current.body!==body||nonce.current.key!==scope)nonce.current={body,id:crypto.randomUUID(),key:scope};
    try{await operatorFetch(user,url,{method:"POST",body:JSON.stringify({...target(row),action:"send",body,nonce:nonce.current.id})});setDraft("");nonce.current=null;await Promise.all([client.invalidateQueries({queryKey:key}),client.invalidateQueries({queryKey:["shipment-thread",user.uid,row.key,row.driverId]})]);}
    catch(e){setError(e instanceof Error?e.message:t("Couldn't send message.","No se pudo enviar."));}
    finally{setBusy(false);}
  }
  function select(row:Conversation){if(busy)return;setSelected(row.key);setDraft("");setError("");nonce.current=null;}
  return <section className="mt-5">
    <h1 className="flex items-center gap-2 text-2xl font-bold sm:text-[30px]"><MessageSquare className="size-7 text-hd-gold-hi"/>{t("Message Center","Centro de mensajes")}</h1>
    <p className="mb-2 mt-1 text-sm text-[#C7CCD3]">{t("Private, transport-linked dispatch conversations","Conversaciones privadas vinculadas al transporte")}</p>
    {role && <p className="mb-4 break-all text-xs font-semibold text-hd-gold-hi" data-testid="message-account">{role==="owner"?t("OPERATOR · DISPATCH","OPERADOR · DESPACHO"):t("DRIVER","CONDUCTOR")} · {user.email}</p>}
    {expectedRole&&listing.data&&listing.data.role!==expectedRole&&<p role="alert" className="mb-3 text-sm text-red-300">{t("Account role does not match this workspace. Sign in again.","El rol de la cuenta no coincide. Inicia sesión otra vez.")}</p>}
    {listing.isError&&<p role="alert" className="mb-3 text-sm text-red-300">{listing.error.message}</p>}
    <div className="grid gap-3 lg:grid-cols-[minmax(200px,300px)_minmax(0,1fr)]">
      <aside className={card}><div className="flex justify-between gap-2"><h2 className="font-bold">{t("Conversations","Conversaciones")}</h2><span className="text-sm text-hd-gold-hi">{rows.filter(r=>r.unread).length} {t("unread","sin leer")}</span></div><div className="my-3 flex items-center gap-2 rounded-lg border border-white/15 bg-[#1B222E] px-3"><Search className="size-4 text-[#C7CCD3]"/><input className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none" value={search} onChange={e=>setSearch(e.target.value)} placeholder={t("Search conversations","Buscar")}/></div>
        <div className="max-h-[500px] space-y-2 overflow-auto">{visible.map(row=><button type="button" key={row.key} disabled={busy} onClick={()=>select(row)} className={"block w-full rounded-lg border p-3 text-left "+(focus?.key===row.key?"border-hd-gold bg-hd-gold/10":"border-white/10")}><p className="flex justify-between gap-1 text-xs text-hd-gold-hi">{row.reference}{row.unread&&<span className="size-2 rounded-full bg-emerald-400"/>}</p><p className="font-semibold">{row.vehicle||row.reference}</p><p className="truncate text-xs text-[#C7CCD3]">{row.lastMessage||t("No messages yet","Sin mensajes")}</p></button>)}</div>
        {!visible.length&&<p className="mt-3 text-sm text-[#C7CCD3]">{listing.isPending?t("Loading…","Cargando…"):t("Assign a transport to a driver to start a conversation.","Asigne un transporte a un conductor para conversar.")}</p>}
      </aside>
      <div className={card+" min-w-0"}>
        {focus?<><header className="border-b border-white/10 pb-3"><h2 className="font-bold">{focus.vehicle||focus.reference}</h2><p className="text-xs text-hd-gold-hi">{focus.reference} · {focus.driver} · {focus.status.replaceAll("_"," ")}</p></header>
          {thread.data&&listing.data&&!roleMatches&&<p role="alert" className="p-2 text-sm text-red-300">{t("Account changed. Refresh or sign in again.","La cuenta cambió. Actualiza o inicia sesión otra vez.")}</p>}
          {thread.isError&&<p role="alert" className="p-2 text-sm text-red-300">{thread.error.message}</p>}
          <div className="flex h-[340px] flex-col gap-2 overflow-auto py-3" aria-live="polite">{roleMatches&&thread.data?.messages.map(message=><div key={message.id} className={"max-w-[85%] rounded-xl px-3 py-2 "+(messageIsOutgoing(message,role)?"self-end bg-hd-gold/20":"self-start bg-white/10")}><p className="text-xs text-hd-gold-hi">{message.sender==="owner"?t("Dispatch","Despacho"):t("Driver","Conductor")+" · "+message.author}</p><p className="whitespace-pre-wrap break-words text-sm">{message.body}</p><p className="mt-1 text-[10px] text-[#C7CCD3]">{new Date(message.at).toLocaleString()}{messageIsOutgoing(message,role)?(message.read?" · "+t("Read","Leído"):" · "+t("Sent","Enviado")):""}</p></div>)}
            {thread.data&&!thread.data.messages.length&&<p className="my-auto text-center text-sm text-[#C7CCD3]">{t("Start the conversation.","Inicie la conversación.")}</p>}
          </div>{thread.data?.limited&&<p className="text-xs text-amber-300">{t("History limited to 1,000 messages.","Historial limitado a 1.000 mensajes.")}</p>}
          {focus.closed?<p className="text-sm text-[#C7CCD3]">{t("Delivered · read-only conversation","Entregado · conversación de solo lectura")}</p>:<form onSubmit={e=>{e.preventDefault();void send()}} className="flex items-end gap-2 border-t border-white/10 pt-3"><textarea value={draft} disabled={busy} onChange={e=>setDraft(e.target.value)} rows={2} maxLength={2000} className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#1B222E] p-2 text-sm" placeholder={t("Write a message…","Escriba un mensaje…")}/><button type="submit" disabled={!roleMatches||!draft.trim()||busy||thread.isError||thread.data?.conversation.driverId!==focus.driverId} className="bg-gold flex min-h-11 items-center gap-1 rounded-full px-4 text-sm font-bold text-[#0A0C10] disabled:opacity-40"><Send className="size-4"/>{t("Send","Enviar")}</button></form>}
          {error&&<p role="alert" className="mt-2 text-sm text-red-300">{error}</p>}</>:<div className="grid min-h-[250px] place-items-center text-center text-sm text-[#C7CCD3]">{t("Select a transport conversation.","Seleccione una conversación.")}</div>}
      </div>
    </div>
  </section>
}
