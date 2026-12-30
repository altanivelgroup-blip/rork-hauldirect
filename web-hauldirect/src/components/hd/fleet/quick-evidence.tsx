import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { ArrowLeft, Camera } from "lucide-react";
import { Card, GoldButton } from "@/components/hd/brand";
import { TextInput } from "@/components/hd/fields";
import { SignoffSection, translator } from "@/components/hd/fleet/forms";
import { operatorFetch } from "@/components/hd/operator-shell";
import type { QuickEvidenceRecord, QuickEvidenceSnapshot } from "@/lib/quick-evidence";
import type { Lang } from "@/lib/fleet-i18n";

const api="/api/fleet?quickEvidence=1";
export function QuickEvidenceWorkspace({user,lang,onClose}:{user:User;lang:Lang;onClose:()=>void}){
  const w=(en:string,es:string)=>lang==="es"?es:en;
  const t=translator(lang), client=useQueryClient(), key=["quick-evidence",user.uid];
  const query=useQuery({queryKey:key,queryFn:()=>operatorFetch<QuickEvidenceSnapshot>(user,api),retry:1});
  const [selected,setSelected]=useState("");
  const [cargoKind,setCargoKind]=useState<"auto"|"freight">("auto");
  const [description,setDescription]=useState("");
  const [customer,setCustomer]=useState("");
  const [vin,setVin]=useState("");
  const [pickupLocation,setPickup]=useState("");
  const [deliveryLocation,setDelivery]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [nonce,setNonce]=useState(()=>crypto.randomUUID());
  const record=query.data?.records.find(r=>r.id===selected);
  function apply(next:QuickEvidenceRecord){
    void client.cancelQueries({queryKey:key});
    client.setQueryData<QuickEvidenceSnapshot>(key,old=>({records:[next,...(old?.records??[]).filter(r=>r.id!==next.id)]}));
    setSelected(next.id);
  }
  async function create(e:React.FormEvent){
    e.preventDefault();
    if(busy||!description.trim())return;
    setBusy(true);setError("");
    try{
      const next=await operatorFetch<QuickEvidenceRecord>(user,api,{method:"POST",body:JSON.stringify({cargoKind,description,customer,vin,pickupLocation,deliveryLocation,clientRequestId:nonce})});
      apply(next);setNonce(crypto.randomUUID());setDescription("");setCustomer("");setVin("");setPickup("");setDelivery("");
    }catch(e){setError(e instanceof Error?e.message:w("Unable to save evidence.","No se pudo guardar la evidencia."));}
    finally{setBusy(false);}
  }
  async function upload(form:FormData){
    const next=await operatorFetch<QuickEvidenceRecord>(user,"/api/fleet/file?quickEvidence=1",{method:"POST",body:form});
    apply(next);
  }
  const input=(id:string,label:string,value:string,set:(s:string)=>void,maxLength:number)=>(
    <label className="block space-y-1 text-sm" htmlFor={id}><span>{label}</span><TextInput id={id} value={value} maxLength={maxLength} onChange={e=>set(e.target.value)} disabled={busy}/></label>
  );
  return <main className="mx-auto max-w-5xl space-y-4 p-4 pb-20 sm:p-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <button type="button" onClick={onClose} className="inline-flex items-center gap-2 rounded-lg border border-hd-gold/40 px-4 py-2"><ArrowLeft className="size-4"/>{w("Back","Volver")}</button>
      <h1 className="flex items-center gap-2 text-2xl font-black"><Camera className="size-6 text-hd-gold-hi"/>{w("Quick Evidence","Evidencia rápida")}</h1>
    </header>
    <p className="text-sm text-[#C7CCD3]">{w("Record cargo condition for direct customer calls. No dispatch, price, or truck registration required.","Documenta el estado de la carga por llamadas directas. No necesitas despacho, precio ni registro de camión.")}</p>
    {query.isError && <Card><p role="alert">{query.error.message}</p><button type="button" className="mt-2 underline" onClick={()=>void query.refetch()}>{w("Retry","Reintentar")}</button></Card>}
    {query.isLoading && <p role="status">{w("Loading evidence…","Cargando evidencia…")}</p>}
    {query.data && <Card className="space-y-3">
      <label htmlFor="qe-record" className="text-sm font-semibold">{w("Evidence records","Registros de evidencia")}</label>
      <select id="qe-record" value={selected} onChange={e=>{setSelected(e.target.value);setError("");}} disabled={busy} className="block w-full rounded-lg border border-hd-gold/40 bg-[#0A0C10] p-3">
        <option value="">{w("New evidence record","Nuevo registro de evidencia")}</option>
        {query.data.records.map(r=><option key={r.id} value={r.id}>{r.reference} · {r.description} · {r.status==="delivered"?w("Complete","Completo"):w("In progress","En proceso")}</option>)}
      </select>
      {!record && <form onSubmit={create} className="space-y-3">
        <fieldset className="grid grid-cols-2 gap-2"><legend className="mb-2 text-sm font-semibold">{w("Cargo type","Tipo de carga")}</legend>
          {(["auto","freight"] as const).map(k=><button key={k} type="button" onClick={()=>setCargoKind(k)} aria-pressed={cargoKind===k} className={"rounded-lg border border-hd-gold/40 p-3 "+(cargoKind===k?"bg-gold text-black":"")}>{k==="auto"?"Auto":w("Freight","Carga")}</button>)}
        </fieldset>
        {input("qe-desc",w("Cargo description (required)","Descripción de carga (obligatoria)"),description,setDescription,200)}
        {cargoKind==="auto"&&input("qe-vin",w("VIN (if known)","VIN (si se conoce)"),vin,setVin,17)}
        {input("qe-customer",w("Customer (optional)","Cliente (opcional)"),customer,setCustomer,120)}
        {input("qe-from",w("Pickup location (optional)","Lugar de recogida (opcional)"),pickupLocation,setPickup,200)}
        {input("qe-to",w("Delivery location (optional)","Lugar de entrega (opcional)"),deliveryLocation,setDelivery,200)}
        {error&&<p role="alert" className="text-red-300">{error}</p>}
        <GoldButton type="submit" disabled={!description.trim()} loading={busy}>{w("Create evidence record","Crear registro de evidencia")}</GoldButton>
      </form>}
    </Card>}
    {record && <>
      <Card className="space-y-2"><p className="text-hd-gold-hi font-bold">{record.reference}</p><h2 className="text-xl font-bold">{record.description}</h2>
        <p className="text-sm">{[record.customer,record.vin].filter(Boolean).join(" · ")}</p>
        <p className="text-sm">{[record.pickupLocation,record.deliveryLocation].filter(Boolean).join(" → ")}</p>
        <p className="text-sm">{record.status==="delivered"?w("Pickup and delivery evidence complete","Evidencia de recogida y entrega completa"):w("Evidence in progress","Evidencia en proceso")}</p>
      </Card>
      <SignoffSection key={record.id+"pickup"} user={user} load={record} phase="pickup" t={t} lang={lang} onQuickUpload={upload}/>
      <SignoffSection key={record.id+"delivery"} user={user} load={record} phase="delivery" t={t} lang={lang} onQuickUpload={upload}/>
    </>}
  </main>;
}
