import { useState } from "react";
import { Pencil } from "lucide-react";
import { GoldButton } from "@/components/hd/brand";
import { TextInput } from "@/components/hd/fields";
import { canEditDispatch,canEditDispatchField,DISPATCH_EDIT_FIELDS,dispatchEditPatch,dispatchEditValues } from "@/lib/dispatch-edit";
import type { DispatchEditValues } from "@/lib/dispatch-edit";
import type { FleetLoad } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";
import type { Act } from "./forms";

export function EditShipmentButton({load,owner,lang,onEdit}:{load:FleetLoad;owner:boolean;lang:Lang;onEdit:()=>void}){
  if(!owner||!canEditDispatch(load))return null;
  const title=lang==="es"?"Editar envío":"Edit shipment";
  return <button type="button" aria-label={title+" "+load.reference} title={title}
    className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-hd-gold/40 px-3 text-xs font-semibold text-hd-gold-hi hover:bg-hd-gold/10"
    onClick={onEdit}><Pencil className="size-4" aria-hidden="true"/>{title}</button>;
}
export function DispatchEditForm({load,lang,act,onDone}:{load:FleetLoad;lang:Lang;act:Act;onDone:()=>void}){
  const [initial]=useState(()=>dispatchEditValues(load));
  const [values,setValues]=useState<DispatchEditValues>(initial);
  const [busy,setBusy]=useState(false);
  const [localError,setLocalError]=useState("");
  const w=(en:string,es:string)=>lang==="es"?es:en;
  const dirty=DISPATCH_EDIT_FIELDS.some(f=>values[f.key]!==initial[f.key]);
  async function save(){
    if(busy||!dirty)return;
    setLocalError("");
    const fields=DISPATCH_EDIT_FIELDS.filter(f=>values[f.key]!==initial[f.key]);
    const before=Object.fromEntries(fields.map(f=>[f.key,initial[f.key]]));
    const changes=Object.fromEntries(fields.map(f=>[f.key,values[f.key]]));
    try{dispatchEditPatch(load,before,changes);}catch(e){setLocalError(e instanceof Error?e.message:w("Check your changes.","Revisa los cambios."));return;}
    setBusy(true);
    try{if(await act({action:"editDispatch",id:load.id,before,changes}))onDone();}
    finally{setBusy(false);}
  }
  return <form className="space-y-5" onSubmit={e=>{e.preventDefault();void save();}}>
    <p className="font-mono text-sm text-hd-gold-hi">{load.reference}</p>
    <p className="text-sm text-[#C7CCD3]">{w("Correct dates, appointment times and clerical details. Signed evidence and completed stages stay protected.","Corrige fechas, horarios y datos administrativos. La evidencia firmada y las etapas completadas siguen protegidas.")}</p>
    {(["pickup","delivery","notes"] as const).map(group=><fieldset key={group} disabled={busy} className="space-y-3 rounded-xl border border-hd-gold/20 p-3">
      <legend className="px-1 font-semibold text-hd-gold-hi">{group==="pickup"?w("Pickup","Recogida"):group==="delivery"?w("Delivery","Entrega"):w("Notes","Notas")}</legend>
      <div className="grid grid-cols-2 gap-3">
      {DISPATCH_EDIT_FIELDS.filter(f=>f.group===group).map(f=>{
        const allowed=canEditDispatchField(load,f.key);
        const id="edit-"+f.key;
        const type="type" in f?f.type:"text";
        return <label key={f.key} htmlFor={id} className={type==="time"?"min-w-0":"col-span-2 min-w-0"}>
          <span className="mb-1 block text-xs font-semibold">{f[lang]}</span>
          {f.key==="transportNotes"?<textarea id={id} disabled={!allowed} maxLength={f.max} className="min-h-24 w-full rounded-lg border border-hd-gold/25 bg-[#141A24] p-2 text-sm disabled:opacity-50" value={values[f.key]} onChange={e=>setValues(v=>({...v,[f.key]:e.target.value}))}/>:<TextInput id={id} type={type} disabled={!allowed} maxLength={f.max} value={values[f.key]} onChange={e=>setValues(v=>({...v,[f.key]:e.target.value}))}/>}
          {!allowed&&<span className="text-[11px] text-[#C7CCD3]/70">{w("Protected","Protegido")}</span>}
        </label>;
      })}
      </div>
    </fieldset>)}
    {localError&&<p role="alert" className="text-sm text-red-300">{localError}</p>}
    <GoldButton type="submit" loading={busy} disabled={!dirty||busy}>{w("Save shipment changes","Guardar cambios")}</GoldButton>
  </form>;
}
