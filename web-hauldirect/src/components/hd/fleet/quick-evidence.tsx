import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { ArrowLeft, Camera, ImagePlus } from "lucide-react";
import { Card, GoldButton } from "@/components/hd/brand";
import { TextInput } from "@/components/hd/fields";
import { SignoffSection, translator, jpeg } from "@/components/hd/fleet/forms";
import { operatorFetch } from "@/components/hd/operator-shell";
import type { QuickEvidenceRecord, QuickEvidenceSnapshot } from "@/lib/quick-evidence";
import type { Lang } from "@/lib/fleet-i18n";

const api="/api/fleet?quickEvidence=1";
export function QuickEvidenceWorkspace({user,lang,onClose}:{user:User;lang:Lang;onClose:()=>void}){
  const w=(en:string,es:string)=>lang==="es"?es:en;
  const t=translator(lang), client=useQueryClient(), key=["quick-evidence",user.uid];
  const query=useQuery({queryKey:key,queryFn:()=>operatorFetch<QuickEvidenceSnapshot>(user,api),retry:1});
  const [selected,setSelected]=useState("");
  const [cargoKind,setCargoKind]=useState<"auto"|"freight"|null>(null);
  const [description,setDescription]=useState("");
  const [customer,setCustomer]=useState("");
  const [vin,setVin]=useState("");
  const [pickupLocation,setPickup]=useState("");
  const [deliveryLocation,setDelivery]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [nonce,setNonce]=useState(()=>crypto.randomUUID());
  const [details,setDetails]=useState(false);
  const inFlight=useRef(false);
  const record=query.data?.records.find(r=>r.id===selected);
  function apply(next:QuickEvidenceRecord){
    void client.cancelQueries({queryKey:key});
    client.setQueryData<QuickEvidenceSnapshot>(key,old=>({records:[next,...(old?.records??[]).filter(r=>r.id!==next.id)]}));
    setSelected(next.id);
  }
  async function startEvidence(file?:File){
    if(inFlight.current||!cargoKind)return;
    inFlight.current=true;setBusy(true);setError("");
    try{
      // Decode before creating a record so a cancelled/invalid camera image
      // does not create empty records. The browser camera is user-initiated.
      const photo=file?await jpeg(file):null;
      const next=await operatorFetch<QuickEvidenceRecord>(user,api,{method:"POST",body:JSON.stringify({cargoKind,description,customer,vin,pickupLocation,deliveryLocation,clientRequestId:nonce})});
      apply(next);setNonce(crypto.randomUUID());setDescription("");setCustomer("");setVin("");setPickup("");setDelivery("");setDetails(false);setCargoKind(null);
      if(photo){
        const form=new FormData();
        form.set("id",next.id);form.set("phase","pickup");form.set("kind","photo");
        form.set("file",new File([photo],"pickup.jpg",{type:"image/jpeg"}));
        try{await upload(form);}catch(e){setError(w("The record was saved, but the first photo was not confirmed. Review the pickup photo area and retry if needed.","Se guardó el registro, pero no se confirmó la primera foto. Revisa las fotos de recogida y vuelve a intentar si es necesario.")+(e instanceof Error?" "+e.message:""));}
      }
    }catch(e){setError(e instanceof Error?e.message:w("Unable to save evidence.","No se pudo guardar la evidencia."));}
    finally{inFlight.current=false;setBusy(false);}
  }
  async function upload(form:FormData){
    const next=await operatorFetch<QuickEvidenceRecord>(user,"/api/fleet/file?quickEvidence=1",{method:"POST",body:form});
    apply(next);
  }
  async function confirm(id:string,phase:"pickup"|"delivery"){
    const next=await operatorFetch<QuickEvidenceRecord>(user,api,{method:"POST",body:JSON.stringify({action:"confirm",id,phase})});apply(next);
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
      {!record && <div className="space-y-4">
        <fieldset className="grid grid-cols-2 gap-2"><legend className="mb-2 text-sm font-semibold">{w("Choose cargo type","Elige el tipo de carga")}</legend>
          {(["auto","freight"] as const).map(k=><button key={k} type="button" onClick={()=>setCargoKind(k)} disabled={busy} aria-pressed={cargoKind===k} className={"rounded-lg border border-hd-gold/40 p-4 text-lg font-bold "+(cargoKind===k?"bg-gold text-black":"")}>{k==="auto"?"Auto":w("Freight","Carga")}</button>)}
        </fieldset>
        <div className="space-y-2">
          <h2 className="text-xl font-bold">{w("Capture pickup evidence","Captura evidencia de recogida")}</h2>
          <label className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl bg-gold p-4 font-bold text-[#0A0C10] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
            <Camera className="size-9"/>{w("Take pickup photo","Tomar foto de recogida")}
            <input type="file" accept="image/*" capture="environment" aria-label={w("Take pickup photo","Tomar foto de recogida")} className="sr-only" disabled={!cargoKind||busy} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void startEvidence(file);}}/>
          </label>
          <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-hd-gold/40 p-3 font-semibold text-hd-gold-hi has-[:disabled]:opacity-50">
            <ImagePlus className="size-5"/>{w("Choose an existing photo","Elegir una foto existente")}
            <input type="file" accept="image/*" aria-label={w("Choose an existing photo","Elegir una foto existente")} className="sr-only" disabled={!cargoKind||busy} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void startEvidence(file);}}/>
          </label>
          {busy&&<p role="status" className="text-sm text-[#C7CCD3]">{w("Saving evidence…","Guardando evidencia…")}</p>}
        </div>
        <button type="button" className="text-sm font-semibold underline" disabled={busy} aria-expanded={details} onClick={()=>setDetails(v=>!v)}>{details?w("Hide optional details","Ocultar detalles opcionales"):w("Add optional cargo details","Agregar detalles opcionales")}</button>
        {details&&<div className="space-y-3">
          {input("qe-desc",w("Cargo description (optional)","Descripción de carga (opcional)"),description,setDescription,200)}
          {cargoKind==="auto"&&input("qe-vin",w("VIN (if known)","VIN (si se conoce)"),vin,setVin,17)}
          {input("qe-customer",w("Customer (optional)","Cliente (opcional)"),customer,setCustomer,120)}
          {input("qe-from",w("Pickup location (optional)","Lugar de recogida (opcional)"),pickupLocation,setPickup,200)}
          {input("qe-to",w("Delivery location (optional)","Lugar de entrega (opcional)"),deliveryLocation,setDelivery,200)}
        </div>}
        <GoldButton type="button" disabled={!cargoKind} loading={busy} onClick={()=>void startEvidence()}>{w("Start evidence session without a photo yet","Iniciar evidencia sin foto aún")}</GoldButton>
      </div>}
    </Card>}
    {error&&<p role="alert" className="rounded-lg border border-red-400/40 p-3 text-red-300">{error}</p>}
    {record&&busy&&<p role="status">{w("Saving first pickup photo…","Guardando primera foto de recogida…")}</p>}
    {record && !busy && <>
      <Card className="space-y-2"><p className="text-hd-gold-hi font-bold">{record.reference}</p><h2 className="text-xl font-bold">{record.description}</h2>
        <p className="text-sm">{[record.customer,record.vin].filter(Boolean).join(" · ")}</p>
        <p className="text-sm">{[record.pickupLocation,record.deliveryLocation].filter(Boolean).join(" → ")}</p>
        <p className="text-sm">{record.status==="delivered"?w("Pickup and delivery evidence complete","Evidencia de recogida y entrega completa"):w("Evidence in progress","Evidencia en proceso")}</p>
      </Card>
      <SignoffSection key={record.id+"pickup"} user={user} load={record} phase="pickup" t={t} lang={lang} onQuickUpload={upload} quickConfirmation={{confirmedAt:record.pickupConfirmedAt,onConfirm:()=>confirm(record.id,"pickup")}}/>
      <SignoffSection key={record.id+"delivery"} user={user} load={record} phase="delivery" t={t} lang={lang} onQuickUpload={upload} quickConfirmation={{confirmedAt:record.deliveryConfirmedAt,onConfirm:()=>confirm(record.id,"delivery")}}/>
    </>}
  </main>;
}
