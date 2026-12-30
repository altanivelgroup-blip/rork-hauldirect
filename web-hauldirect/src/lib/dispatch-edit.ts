// Owner-only clerical correction contract, shared with the disconnected builder.
// No status, VIN, evidence, assignment, rates, billing or contact auto-send edits.
import type { FleetLoad, Signoff } from "./fleet";

export const DISPATCH_EDIT_FIELDS = [
  { key:"originBusiness",en:"Pickup business",es:"Empresa de recogida",max:120,group:"pickup" },
  { key:"originStreet",en:"Pickup street",es:"Calle de recogida",max:160,group:"pickup" },
  { key:"originCity",en:"Pickup city",es:"Ciudad de recogida",max:60,group:"pickup" },
  { key:"originState",en:"Pickup state",es:"Estado de recogida",max:2,group:"pickup" },
  { key:"originZip",en:"Pickup ZIP",es:"Código postal de recogida",max:10,group:"pickup" },
  { key:"originContactName",en:"Pickup contact",es:"Contacto de recogida",max:100,group:"pickup" },
  { key:"originContactPhone",en:"Pickup phone",es:"Teléfono de recogida",max:30,group:"pickup" },
  { key:"pickupDate",en:"Pickup date",es:"Fecha de recogida",max:10,group:"pickup",type:"date" },
  { key:"pickupStart",en:"Window start",es:"Hora inicial",max:5,group:"pickup",type:"time" },
  { key:"pickupEnd",en:"Window end",es:"Hora final",max:5,group:"pickup",type:"time" },
  { key:"destBusiness",en:"Delivery business",es:"Empresa de entrega",max:120,group:"delivery" },
  { key:"destStreet",en:"Delivery street",es:"Calle de entrega",max:160,group:"delivery" },
  { key:"destCity",en:"Delivery city",es:"Ciudad de entrega",max:60,group:"delivery" },
  { key:"destState",en:"Delivery state",es:"Estado de entrega",max:2,group:"delivery" },
  { key:"destZip",en:"Delivery ZIP",es:"Código postal de entrega",max:10,group:"delivery" },
  { key:"destContactName",en:"Delivery contact",es:"Contacto de entrega",max:100,group:"delivery" },
  { key:"destContactPhone",en:"Delivery phone",es:"Teléfono de entrega",max:30,group:"delivery" },
  { key:"deliveryDate",en:"Delivery date",es:"Fecha de entrega",max:10,group:"delivery",type:"date" },
  { key:"deliveryStart",en:"Window start",es:"Hora inicial",max:5,group:"delivery",type:"time" },
  { key:"deliveryEnd",en:"Window end",es:"Hora final",max:5,group:"delivery",type:"time" },
  { key:"transportNotes",en:"Transport notes",es:"Notas de transporte",max:1000,group:"notes" },
] as const;
export type DispatchEditKey = (typeof DISPATCH_EDIT_FIELDS)[number]["key"];
export type DispatchEditValues = Record<DispatchEditKey,string>;
type Values = Partial<DispatchEditValues>;
export class DispatchEditError extends Error {
  constructor(message:string,readonly code:"invalid"|"locked"|"stale"){super(message);}
}
const invalid=(message:string):never=>{throw new DispatchEditError(message,"invalid");};
const locked=():never=>{throw new DispatchEditError("This shipment field is protected by its evidence, invoice or completed stage.","locked");};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const hasEvidence=(s:Signoff):boolean=>!s||!Array.isArray(s.photos)||s.photos.length>0||
  typeof s.signerName!=="string"||typeof s.signedAt!=="string"||typeof s.signatureKey!=="string"||
  !!(s.signerName||s.signedAt||s.signatureKey||s.signedBy);
const text=(load:FleetLoad,key:DispatchEditKey)=>typeof load[key]==="string"?load[key] as string:"";
export function dispatchEditValues(load:FleetLoad):DispatchEditValues {
  return Object.fromEntries(DISPATCH_EDIT_FIELDS.map(f=>[f.key,text(load,f.key)])) as DispatchEditValues;
}
export function canEditDispatchField(load:FleetLoad,key:DispatchEditKey):boolean {
  if(!["booked","en_route","in_transit"].includes(load.status)||load.invoiceId||hasEvidence(load.delivery))return false;
  // The signed pickup document includes both route endpoints. Keep all route
  // and pickup details frozen once pickup evidence exists or transport begins.
  if(key==="deliveryDate"||key==="deliveryStart"||key==="deliveryEnd")return true;
  return (load.status==="booked"||load.status==="en_route")&&!hasEvidence(load.pickup);
}
export function canEditDispatch(load:FleetLoad):boolean {
  return DISPATCH_EDIT_FIELDS.some(f=>canEditDispatchField(load,f.key));
}
const date=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const time=(v:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
export function dispatchEditPatch(load:FleetLoad,before:unknown,changes:unknown):Values {
  if(!object(before)||!object(changes))invalid("Invalid edit.");
  const expected=before as Record<string,unknown>,updates=changes as Record<string,unknown>;
  const keys=Object.keys(updates);
  if(!keys.length||keys.length>DISPATCH_EDIT_FIELDS.length||Object.keys(expected).length!==keys.length||keys.some(k=>!Object.hasOwn(expected,k)))invalid("Invalid edit fields.");
  const values=dispatchEditValues(load),patch:Values={};
  for(const key of keys){
    const field=DISPATCH_EDIT_FIELDS.find(f=>f.key===key);
    if(!field||typeof updates[key]!=="string"||typeof expected[key]!=="string")invalid("Invalid edit field.");
    const f=field!;
    const proposed=updates[key] as string;
    if(proposed.length>f.max)invalid("An edit exceeds the allowed field length.");
    if(!canEditDispatchField(load,f.key))locked();
    if(expected[key]!==values[f.key])throw new DispatchEditError("The shipment changed. Refresh and reopen the editor.","stale");
    const value=f.key==="originState"||f.key==="destState"?proposed.trim().toUpperCase():proposed.trim();
    if(value===values[f.key])continue;
    if((f.key==="originState"||f.key==="destState")&&!/^[A-Z]{2}$/.test(value))invalid("Use a two-letter state.");
    if((f.key==="originCity"||f.key==="destCity")&&!value)invalid("Enter the city.");
    if((f.key==="originStreet"||f.key==="destStreet")&&load.shipmentKind&&!value)invalid("Enter the street address.");
    if("type" in f&&f.type==="date"&&!date(value))invalid("Enter a valid calendar date.");
    if("type" in f&&f.type==="time"&&value&&!time(value))invalid("Use a valid 24-hour time.");
    patch[f.key]=value;
  }
  const next={...values,...patch};
  if(("pickupDate" in patch||"deliveryDate" in patch)&&(!date(next.pickupDate)||!date(next.deliveryDate)||next.deliveryDate<next.pickupDate))invalid("Delivery must be on or after pickup.");
  for(const [start,end] of [["pickupStart","pickupEnd"],["deliveryStart","deliveryEnd"]] as const){
    if((start in patch||end in patch)&&((next[start]&&!time(next[start]))||(next[end]&&!time(next[end]))||(next[start]&&next[end]&&next[end]<next[start])))invalid("The appointment window must end after it starts.");
  }
  if(!Object.keys(patch).length)invalid("No changes to save.");
  return patch;
}
