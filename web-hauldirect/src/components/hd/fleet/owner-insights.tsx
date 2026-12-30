import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { Activity, ArrowRight, Bell, FileText, Truck } from "lucide-react";
import { useState } from "react";
import { Badge, Card } from "@/components/hd/brand";
import { EvidenceActions } from "@/components/hd/fleet/evidence";
import type { OpenEvidence } from "@/components/hd/fleet/evidence";
import { operatorFetch } from "@/components/hd/operator-shell";
import { useTracking } from "@/components/hd/tracking/center";
import { money } from "@/lib/fleet";
import { fleetDocumentReady, MAX_FLEET_PDF_BYTES } from "@/lib/fleet-documents";
import type { FleetLoad, Phase, FleetSnapshot } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";
import type { TransportRequestRecord } from "@/lib/transport-request";
import type { MessageSnapshot } from "@/lib/tracking/messages";
import type { TrackingRow } from "@/lib/tracking/model";
import { vehicleLabel, workspaceLabel } from "@/lib/transport-workspace";
import type { WorkspaceView } from "@/components/hd/fleet/workspace";

const action = "inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-hd-gold/40 px-4 text-sm font-semibold text-hd-gold-hi";
const place=(stop:TrackingRow["pickup"])=>[stop.city,stop.state].filter(Boolean).join(", ")||stop.zip||"—";
const title="text-[28px] font-bold tracking-tight sm:text-[32px]";
const reportError = "text-sm text-red-300";
function useOperatorRequests(user:User) {
  return useQuery({queryKey:["operator-requests",user.uid],queryFn:()=>operatorFetch<{requests:TransportRequestRecord[]}>(user,"/api/requests"),refetchInterval:60000,retry:1});
}
function useRequestLoads(user:User) {
  const query=useTracking(user);
  return {query,rows:(query.data?.rows??[]).filter(row=>row.source==="request")};
}
// Actual confirmed operator requests are distinct from self-dispatch fleetLoads.
// This section reuses the same authenticated tracking feed as Live Operations.
export function ActiveRequestLoads({user,lang,onTrack}:{user:User;lang:Lang;onTrack:(key:string)=>void}) {
  const w=(en:string,es:string)=>workspaceLabel(lang,en,es), {query,rows}=useRequestLoads(user);
  if(!query.data && query.isPending) return <p className="mt-4 text-sm text-[#C7CCD3]">{w("Loading confirmed requests…","Cargando solicitudes confirmadas…")}</p>;
  if(query.isError) return <p role="alert" className={"mt-4 "+reportError}>{w("Could not load confirmed requests.","No se pudieron cargar las solicitudes confirmadas.")} <button type="button" className="underline" onClick={()=>void query.refetch()}>{w("Retry","Reintentar")}</button></p>;
  if(!rows.length) return null;
  return <section className="mt-5">
    <h2 className="mb-3 font-bold">{w("Confirmed transport requests","Solicitudes de transporte confirmadas")} ({rows.length})</h2>
    <div className="grid gap-3 md:grid-cols-2">{rows.map(row=><Card key={row.key}>
      <div className="flex items-center justify-between gap-2"><p className="font-mono text-xs text-hd-gold-hi">{row.reference}</p><Badge>{row.status.replaceAll("_"," ")}</Badge></div>
      <h3 className="mt-2 font-bold">{row.vehicle||row.reference}</h3><p className="mt-2 text-sm text-[#C7CCD3]">{place(row.pickup)} → {place(row.delivery)}</p>
      <div className="mt-4 flex flex-wrap gap-2"><Link to="/operator/jobs/$id" params={{id:row.id}} className={action}>{w("Manage transport","Gestionar transporte")}</Link><button type="button" className={action} onClick={()=>onTrack(row.key)}>{w("Track","Rastrear")}<ArrowRight className="size-4"/></button></div>
    </Card>)}</div>
    <h2 className="mt-6 font-bold">{w("Self-dispatch loads","Cargas de autodespacho")}</h2>
  </section>;
}
// Finished request jobs remain visible after they leave the active GPS feed.
export function CompletedRequestLoads({user,lang}:{user:User;lang:Lang}) {
  const w=(en:string,es:string)=>workspaceLabel(lang,en,es), query=useOperatorRequests(user);
  const rows=(query.data?.requests??[]).filter(row=>row.status==="confirmed"&&row.jobStatus==="delivered");
  if(query.isPending)return <p className="mt-4 text-sm text-[#C7CCD3]">{w("Loading delivered requests…","Cargando solicitudes entregadas…")}</p>;
  if(query.isError)return <p role="alert" className={"mt-4 "+reportError}>{w("Delivered request history unavailable.","Historial de solicitudes no disponible.")}</p>;
  if(!rows.length)return null;
  return <section className="mt-5"><h2 className="mb-3 font-bold">{w("Delivered transport requests","Solicitudes entregadas")} ({rows.length})</h2><div className="grid gap-3 md:grid-cols-2">{rows.map(row=><Card key={row.id}><p className="font-mono text-xs text-hd-gold-hi">{row.reference}</p><h3 className="my-2 font-bold">{row.vehicleYear} {row.vehicleMake} {row.vehicleModel}</h3><Badge tone="success">{w("Delivered","Entregado")}</Badge><p className="mt-2 text-sm text-[#C7CCD3]">{row.pickupPlace||row.pickupZip} → {row.deliveryPlace||row.deliveryZip}</p><Link to="/operator/jobs/$id" params={{id:row.id}} className={"mt-4 "+action}>{w("Open transport & documents","Abrir transporte y documentos")}</Link></Card>)}</div><h2 className="mt-6 font-bold">{w("Delivered self-dispatch loads","Cargas propias entregadas")}</h2></section>;
}
function SignedDocumentActions({load,user,lang}:{load:FleetLoad;user:User;lang:Lang}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const w=(en:string,es:string)=>workspaceLabel(lang,en,es);
  async function download(phase:Phase) {
    if(busy||!fleetDocumentReady(load,phase))return;
    setBusy(true);setError("");
    try {
      const token=await user.getIdToken();
      const res=await fetch("/api/fleet/file?id="+encodeURIComponent(load.id)+"&document="+phase,{headers:{Authorization:"Bearer "+token,Accept:"application/pdf"},cache:"no-store",redirect:"error"});
      if(!res.ok||res.headers.get("content-type")?.split(";")[0]!=="application/pdf"||Number(res.headers.get("content-length")||0)>MAX_FLEET_PDF_BYTES)throw new Error("unavailable");
      const bytes=await res.arrayBuffer();
      if(bytes.byteLength>MAX_FLEET_PDF_BYTES||new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-")throw new Error("invalid");
      const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
      try {const a=document.createElement("a");a.href=url;a.download=(load.reference.replace(/[^A-Za-z0-9_-]/g,"")||"shipment")+"-"+(phase==="pickup"?"BOL":"POD")+".pdf";document.body.append(a);a.click();a.remove();}
      finally {setTimeout(()=>URL.revokeObjectURL(url),1000);}
    } catch {setError(w("Signed document unavailable. Check evidence and retry.","Documento firmado no disponible. Revisa la evidencia e inténtalo de nuevo."));}
    finally {setBusy(false);}
  }
  return <div className="mt-3 flex flex-wrap gap-2">{(["pickup","delivery"] as const).map(phase=>fleetDocumentReady(load,phase)?<button key={phase} disabled={busy} className={action} onClick={()=>void download(phase)}><FileText className="size-4"/>{phase==="pickup"?w("Download BOL","Descargar BOL"):w("Download POD","Descargar POD")}</button>:null)}{error&&<p role="alert" className={reportError}>{error}</p>}</div>;
}
export function OwnerDocuments({data,user,lang,onEvidence}:{data:FleetSnapshot;user:User;lang:Lang;onEvidence:OpenEvidence}) {
  const w=(en:string,es:string)=>workspaceLabel(lang,en,es),{query,rows}=useRequestLoads(user);
  const history=useOperatorRequests(user);
  const completed=(history.data?.requests??[]).filter(row=>row.status==="confirmed"&&row.jobStatus==="delivered");
  const [search,setSearch]=useState("");
  const matches=(s:string)=>s.toLowerCase().includes(search.trim().toLowerCase());
  const loads=data.loads.filter(l=>matches([l.reference,vehicleLabel(l),l.vin].join(" ")));
  const requests=rows.filter(row=>matches([row.reference,row.vehicle].join(" ")));
  const closed=completed.filter(row=>matches([row.reference,row.vehicleYear,row.vehicleMake,row.vehicleModel,row.vin].join(" ")));
  return <section className="mt-5"><h1 className={title}>{w("BOL Documents","Documentos BOL")}</h1><p className="mt-1 text-sm text-[#C7CCD3]">{w("Pickup BOL evidence, delivery POD evidence, photos and signatures.","Evidencia BOL de recogida y POD de entrega, fotos y firmas.")}</p>
    <input type="search" value={search} onChange={e=>setSearch(e.target.value)} aria-label={w("Search documents","Buscar documentos")} placeholder={w("Reference, vehicle or VIN","Referencia, vehículo o VIN")} className="mt-4 w-full rounded-xl border border-hd-gold/30 bg-[#141A24] px-4 py-3 text-sm"/>
    <div className="mt-4 grid gap-3 md:grid-cols-2">{loads.map(load=><Card key={load.id}><p className="font-mono text-xs text-hd-gold-hi">{load.reference}</p><h2 className="mt-2 font-bold">{vehicleLabel(load)}</h2><p className="mt-1 text-xs text-[#C7CCD3]">{load.originCity}, {load.originState} → {load.destCity}, {load.destState}</p><div className="mt-4"><EvidenceActions load={load} lang={lang} onOpen={onEvidence}/>{data.documentsVersion===1&&<SignedDocumentActions load={load} user={user} lang={lang}/>}</div></Card>)}
      {requests.map(row=><Card key={row.key}><p className="font-mono text-xs text-hd-gold-hi">{row.reference}</p><h2 className="mt-2 font-bold">{row.vehicle||row.reference}</h2><p className="mt-1 text-xs text-[#C7CCD3]">{place(row.pickup)} → {place(row.delivery)}</p><Link to="/operator/jobs/$id" params={{id:row.id}} className={"mt-4 "+action}><FileText className="size-4"/>{w("Open job inspections & reports","Abrir inspecciones e informes")}</Link></Card>)}
      {closed.map(row=><Card key={"delivered:"+row.id}><p className="font-mono text-xs text-hd-gold-hi">{row.reference}</p><h2 className="my-2 font-bold">{row.vehicleYear} {row.vehicleMake} {row.vehicleModel}</h2><Badge tone="success">{w("Delivered","Entregado")}</Badge><Link to="/operator/jobs/$id" params={{id:row.id}} className={"mt-4 "+action}><FileText className="size-4"/>{w("Open completed inspection reports","Abrir informes completados")}</Link></Card>)}
    </div>
    {history.isError && <p role="alert" className={"mt-4 "+reportError}>{w("Delivered request documents unavailable.","Documentos de solicitudes entregadas no disponibles.")}</p>}
    {query.isError && <p className={"mt-4 "+reportError}>{w("Request inspections could not be loaded.","No se pudieron cargar las inspecciones.")}</p>}
    {query.isPending&&<p className="mt-4 text-sm text-[#C7CCD3]">{w("Loading request inspections…","Cargando inspecciones…")}</p>}
    {!loads.length&&!requests.length&&!closed.length&&!query.isPending&&!history.isPending&&!query.isError&&!history.isError&&<Card className="mt-4 py-10 text-center"><FileText className="mx-auto mb-3 size-10 text-hd-gold-hi"/>{w("No matching transport documents","No hay documentos coincidentes")}</Card>}
  </section>;
}
export function OwnerAnalytics({data,lang}:{data:FleetSnapshot;lang:Lang}) {
  const w=(en:string,es:string)=>workspaceLabel(lang,en,es), k=data.kpis;
  const delivered=data.loads.filter(l=>l.status==="delivered");
  const totalMiles=delivered.reduce((sum,l)=>sum+l.loadedMiles+l.deadheadMiles,0);
  const paid=data.invoices.filter(i=>i.status==="paid").reduce((sum,i)=>sum+i.amountCents,0);
  const open=data.invoices.filter(i=>i.status!=="paid").reduce((sum,i)=>sum+i.amountCents,0);
  const overdue=data.invoices.filter(i=>i.status==="overdue").reduce((sum,i)=>sum+i.amountCents,0);
  const metrics=[ [w("30-day gross","Ingresos brutos de 30 días"),k?money(k.gross30Cents):"—"],[w("Average rate / mile","Tarifa media / milla"),k?.avgRatePerMileCents?money(k.avgRatePerMileCents,2):"—"],[w("Available trucks","Camiones disponibles"),k?String(k.availableTrucks):"—"],[w("Delivered self-dispatch loads","Cargas propias entregadas"),String(delivered.length)],[w("Recorded completed miles","Millas completadas registradas"),totalMiles.toLocaleString()],[w("Paid invoices","Facturas pagadas"),money(paid)],[w("Open invoice balance","Saldo abierto"),money(open)],[w("Overdue invoices","Facturas vencidas"),money(overdue)] ];
  return <section className="mt-5"><h1 className={title}>{w("Analytics","Análisis")}</h1><p className="mt-1 text-sm text-[#C7CCD3]">{w("HaulDirect self-dispatch and invoice records. Gross is not profit.","Registros de autodespacho y facturación. Ingresos brutos no son ganancias.")}</p><div className="mt-4 grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">{metrics.map(([label,value])=><Card key={label}><p className="text-sm text-[#C7CCD3]">{label}</p><p className="mt-2 text-2xl font-extrabold text-hd-gold-hi">{value}</p></Card>)}</div></section>;
}
export function OwnerInvoices({data,lang,onInvoice}:{data:FleetSnapshot;lang:Lang;onInvoice:(id:string)=>void}) {
  const w=(en:string,es:string)=>workspaceLabel(lang,en,es);
  const loads=data.loads.filter(l=>l.invoiceId||l.status==="delivered");
  return <section className="mt-5"><h1 className={title}>{w("Invoices & Payment Terms","Facturas y condiciones de pago")}</h1><p className="mt-1 text-sm text-[#C7CCD3]">{w("Manage actual HaulDirect invoices, due dates and payment status. Platform-wide shipper credit terms are not applied.","Gestiona facturas, vencimientos y pagos de HaulDirect.")}</p><div className="mt-4 grid gap-3 lg:grid-cols-2">{loads.map(l=>{const invoice=data.invoices.find(i=>i.id===l.invoiceId);return <Card key={l.id}><div className="flex flex-wrap justify-between gap-2"><p className="font-mono text-xs text-hd-gold-hi">{invoice?.number||l.reference}</p><Badge tone={invoice?.status==="paid"?"success":invoice?.status==="overdue"?"danger":"gold"}>{invoice?.status||w("Not invoiced","Sin factura")}</Badge></div><h2 className="mt-2 font-bold">{vehicleLabel(l)}</h2><p className="mt-2 font-bold text-hd-gold-hi">{money(invoice?.amountCents??l.rateCents,2)}</p>{invoice&&<p className="mt-1 text-sm text-[#C7CCD3]">{w("Due","Vence")} {invoice.dueDate}</p>}<button type="button" onClick={()=>onInvoice(l.id)} className={"mt-4 "+action}>{invoice?w("Open invoice","Abrir factura"):w("Create invoice","Crear factura")}</button></Card>})}</div>{!loads.length&&<Card className="mt-4 py-10 text-center">{w("No invoices or completed self-dispatch loads yet.","Aún no hay facturas ni cargas propias completadas.")}</Card>}</section>;
}
export function OwnerAlerts({data,user,lang,onView}:{data:FleetSnapshot;user:User;lang:Lang;onView:(v:WorkspaceView)=>void}) {
  const w=(en:string,es:string)=>workspaceLabel(lang,en,es), inbox=useQuery({queryKey:["shipment-messages",user.uid],queryFn:()=>operatorFetch<MessageSnapshot>(user,"/api/fleet/messages"),refetchInterval:15000,retry:1});
  const requests=useOperatorRequests(user);
  const newRequests=requests.data?.requests.filter(row=>row.status==="new").length;
  const unread=inbox.data?.conversations.filter(c=>c.unread).length;
  const overdue=data.invoices.filter(i=>i.status==="overdue").length;
  return <section className="mt-5"><h1 className={title}>{w("Notifications","Notificaciones")}</h1><p className="mt-1 text-sm text-[#C7CCD3]">{w("Current operational alerts from live HaulDirect records.","Alertas actuales de los registros de HaulDirect.")}</p><div className="mt-4 grid gap-3 md:grid-cols-2">
    <Card><Bell className="size-5 text-hd-gold-hi"/><p className="mt-2 font-bold">{w("Unread conversations","Conversaciones sin leer")}: {unread??"—"}</p>{inbox.isError&&<p role="alert" className={reportError}>{w("Message status unavailable","Estado no disponible")}</p>}<button className={"mt-3 "+action} type="button" onClick={()=>onView("messages")}>{w("Open messages","Abrir mensajes")}</button></Card>
    <Card><Truck className="size-5 text-hd-gold-hi"/><p className="mt-2 font-bold">{w("Pending direct requests","Solicitudes directas pendientes")}: {data.leads.length}</p><button className={"mt-3 "+action} type="button" onClick={()=>onView("messages")}>{w("Open direct requests in Messages","Abrir solicitudes en Mensajes")}</button></Card>
    <Card><Truck className="size-5 text-hd-gold-hi"/><p className="mt-2 font-bold">{w("New transport requests","Solicitudes nuevas")}: {newRequests??"—"}</p>{requests.isError&&<p role="alert" className={reportError}>{w("Request status unavailable","Estado no disponible")}</p>}<Link to="/operator" className={"mt-3 "+action}>{w("Open requests","Abrir solicitudes")}</Link></Card>
    <Card><Activity className="size-5 text-hd-gold-hi"/><p className="mt-2 font-bold">{w("Overdue invoices","Facturas vencidas")}: {overdue}</p><button className={"mt-3 "+action} type="button" onClick={()=>onView("invoices")}>{w("Open invoices","Abrir facturas")}</button></Card>
  </div></section>;
}
