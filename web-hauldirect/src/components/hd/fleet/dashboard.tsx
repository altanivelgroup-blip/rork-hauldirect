import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { AlertTriangle, ArrowRight, CalendarDays, CircleCheck, ClipboardList, LayoutGrid, List, Loader2, LogOut, PackageCheck, Plus, QrCode, ReceiptText, Search, ShieldAlert, Truck } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { WorkspaceNav, WorkspaceHome, WorkspaceTransports, WorkspaceDirectory, WorkspaceProfile, WorkspaceMessages, WorkspaceMore, workspaceLabel } from "@/components/hd/fleet/workspace";
import type { WorkspaceView } from "@/components/hd/fleet/workspace";
import { loadDraft, writeDraft, vehicleLabel } from "@/lib/transport-workspace";
import { dispatchCounts, dispatchToday, matchesDispatchFilter, matchesDispatchSearch, dispatchOverdueReason, dispatchMilestones, DISPATCH_FILTERS } from "@/lib/dispatch-view";
import type { DispatchFilter } from "@/lib/dispatch-view";
import type { TransportDraft } from "@/lib/transport-workspace";
import type { ReactNode } from "react";

import { AppearanceButton } from "@/components/hd/appearance";
import { DispatchEditForm, EditShipmentButton } from "@/components/hd/fleet/dispatch-edit";
import { Badge, Card, GoldButton, Wordmark } from "@/components/hd/brand";
import { SelectInput, TextInput } from "@/components/hd/fields";
import { CardPanel, InvoiceBadge, InvoicePanel } from "@/components/hd/fleet/billing";
import { EvidenceActions } from "@/components/hd/fleet/evidence";
import type { OpenEvidence } from "@/components/hd/fleet/evidence";
import { defaultEvidencePhase, missingEvidenceForAdvance, phaseComplete, requiredEvidenceForAdvance } from "@/lib/evidence";
import { Drawer, DriverOptions, SignoffSection, UnitForm, driverName, translator } from "@/components/hd/fleet/forms";
import type { Act, T } from "@/components/hd/fleet/forms";
import { operatorFetch } from "@/components/hd/operator-shell";
import { money, ratePerMileCents } from "@/lib/fleet";
import type { FleetLoad, FleetSnapshot, FleetUnit, LoadStatus, Phase } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";
import { cn } from "@/lib/utils";
import { ShipmentWorkspace } from "@/components/hd/fleet/shipment-workspace";
import { freightSummary } from "@/lib/shipment-creation";
import { RoadWorkspace } from "@/components/hd/fleet/road-workspace";
import { FleetMessaging } from "@/components/hd/fleet/fleet-messaging";
import type { PreviewMessages } from "@/components/hd/fleet/fleet-messaging";
import { builderAction, builderSnapshot } from "@/lib/builder-preview";
import { assertPreviewAction, previewDriverView, previewRoster, sampleDriver, savePreviewDriver } from "@/lib/builder-drivers";
import { BuilderEvidence } from "@/lib/builder-evidence";
import type { EvidenceInput } from "@/lib/evidence";
import { DriverHome } from "@/components/hd/fleet/driver-home";
import { OWNER_DRIVER } from "@/lib/fleet";
import { DriverRoster, PreviewDriverProfile } from "@/components/hd/fleet/driver-roster";

const small = "inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-hd-gold/40 px-3.5 text-[13px] font-semibold text-hd-gold-hi active:scale-95 disabled:opacity-50";
const compactSelect = "h-9 rounded-[10px] text-[14px]";

export function LanguageToggle({ lang, onChange }: { lang: Lang; onChange: (lang: Lang) => void }) {
  return (
    <div className="flex rounded-full border border-hd-gold/25 bg-[#141A24] p-1" role="group" aria-label="Language">
      {(["en", "es"] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={lang === l}
          onClick={() => onChange(l)}
          className={cn("h-8 rounded-full px-3 text-[12px] font-bold uppercase", lang === l ? "bg-gold text-[#0A0C10]" : "text-[#F4F1EA]/70")}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

type DashboardProps = { lang: Lang; onLang: (l: Lang) => void; onSignOut: () => void } & ({ user: User; preview?: never } | { user?: never; preview: true });

export function FleetDashboard({ user, preview, lang, onLang, onSignOut }: DashboardProps) {
  const t = translator(lang);
  const client = useQueryClient();
  const key = ["fleet", user?.uid ?? "isolated-builder-preview"];
  const [localData, setLocalData] = useState(() => preview ? builderSnapshot() : null);
  const [previewProfiles,setPreviewProfiles]=useState(()=>preview?[sampleDriver()]:[]);
  const [previewActor,setPreviewActor]=useState(OWNER_DRIVER);
  const [evidenceStore] = useState(() => new BuilderEvidence());
  const previewState = useRef({data: localData, profiles: previewProfiles, actor: previewActor});
  previewState.current = {data: localData, profiles: previewProfiles, actor: previewActor};
  const readPreviewEvidence = useCallback((id: string, fileKey: string) => {
    const {data, profiles, actor} = previewState.current;
    if (!preview || !data || actor !== previewActor) throw new Error("Test evidence unavailable.");
    return evidenceStore.read(data, profiles, actor, id, fileKey);
  }, [preview, previewActor, evidenceStore]);
  const uploadPreviewEvidence = useCallback(async (input: EvidenceInput) => {
    if (!preview) throw new Error("Not a builder preview.");
    await evidenceStore.save(() => {
      const state = previewState.current;
      if (!state.data) throw new Error("No test workspace.");
      return {...state, data: state.data};
    }, previewActor, input, next => {
      previewState.current.data = next;
      setLocalData(next);
    });
  }, [preview, previewActor, evidenceStore]);
  const query = useQuery({ queryKey: key, enabled: Boolean(user && !preview), queryFn: () => { if (!user || preview) throw new Error("Live access requires sign-in."); return operatorFetch<FleetSnapshot>(user, "/api/fleet"); }, refetchInterval: preview ? false : 10_000, retry: 1 });
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [form, setForm] = useState<"load" | "truck" | "trailer" | null>(null);
  const [signoffId, setSignoffId] = useState("");
  const [signoffPhase, setSignoffPhase] = useState<Phase>("pickup");
  const [fleetWanted, setFleetWanted] = useState(false);
  const [truckFilter, setTruckFilter] = useState("");
  const [driverFilter, setDriverFilter] = useState("");
  const [invoiceLoadId, setInvoiceLoadId] = useState("");
  const [editingLoad, setEditingLoad] = useState<FleetLoad | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [leadId, setLeadId] = useState("");
  const [view, setView] = useState<WorkspaceView>("home");
  const [previewMessages,setPreviewMessages]=useState<PreviewMessages>({});
  const [roadSos,setRoadSos]=useState(false);
  const navigateView=(next:WorkspaceView)=>{setRoadSos(false);setView(next);window.scrollTo({top:0,behavior:"instant"});};
  const roadside=()=>{setRoadSos(true);setView("road");window.scrollTo({top:0,behavior:"instant"});};
  const [dispatchFilter, setDispatchFilter] = useState<DispatchFilter>("active");
  const [dispatchSearch, setDispatchSearch] = useState("");
  const [dispatchLayout, setDispatchLayout] = useState<"cards" | "table">("cards");
  const [transportRevision, setTransportRevision] = useState(0);
  const [draft, setDraft] = useState<TransportDraft | null>(() => user && !preview ? loadDraft(user.uid) : null);
  const [draftStored, setDraftStored] = useState(!preview);
  const updateDraft = (next: TransportDraft | null) => {
    setDraft(next);
    setDraftStored(user && !preview ? writeDraft(user.uid, next) : false);
  };

  const apply = (next: FleetSnapshot) => {
    if (preview) { previewState.current.data = next; setLocalData(next); return; }
    void client.cancelQueries({ queryKey: key });
    client.setQueryData(key, next);
  };
  const act: Act = async (body) => {
    setError("");
    setBusyId(typeof body.id === "string" ? body.id : "");
    try {
      const current = previewState.current;
      if (preview && current.data) {
        assertPreviewAction(current.data,current.profiles,current.actor,body);
        apply(builderAction(previewRoster(current.data,current.profiles),body));
        return true;
      }
      if (!user) throw new Error("Sign in to continue.");
      apply(await operatorFetch<FleetSnapshot>(user, "/api/fleet", { method: "POST", body: JSON.stringify(body) }));
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : t("retry"));
      if (!preview) void client.invalidateQueries({ queryKey: key });
      return false;
    } finally {
      setBusyId("");
    }
  };

  const data = preview && localData ? previewDriverView(localData,previewProfiles,previewActor) : query.data;
  const previewProfile=previewActor!==OWNER_DRIVER?previewProfiles.find(p=>p.id===previewActor&&p.active):undefined;
  function switchPreviewActor(id:string) {
    if (!preview||!localData) return;
    previewDriverView(localData,previewProfiles,id);
    previewState.current.actor=id;
    setPreviewActor(id);setError("");setForm(null);setSignoffId("");setInvoiceLoadId("");setEditingLoad(null);setCardOpen(false);setLeadId("");
    setTruckFilter("");setDriverFilter("");setDispatchFilter("active");setDispatchSearch("");setRoadSos(false);setView(id===OWNER_DRIVER?"drivers":"home");
    window.scrollTo({top:0,behavior:"instant"});
  }
  const w = (en: string, es: string) => workspaceLabel(lang, en, es);
  const owner = data?.me.role === "owner";
  const trucks = data?.units.filter((u) => u.kind === "truck") ?? [];
  const fleet = trucks.length >= 2 || (trucks.length >= 1 && (fleetWanted || (owner && Boolean(data?.drivers.length))));
  const single = !fleet;
  const loads = (data?.loads ?? []).filter(
    (l) => (!fleet || !truckFilter || l.truckId === truckFilter) && (!fleet || !driverFilter || l.driverId === driverFilter),
  );
  const today = dispatchToday();
  const counts = dispatchCounts(loads, today);
  const visibleLoads = loads.filter((load) => matchesDispatchFilter(load, dispatchFilter, today) && matchesDispatchSearch(load, dispatchSearch));
  const overdueLoads = loads.filter((load) => matchesDispatchFilter(load, "overdue", today));
  const active = visibleLoads.filter((l) => l.status !== "delivered");
  const done = visibleLoads.filter((l) => l.status === "delivered").reverse();
  const LoadPresentation = dispatchLayout === "cards" ? LoadCards : LoadTable;
  const signing = data?.loads.find((l) => l.id === signoffId);
  const openEvidence: OpenEvidence = (id, phase) => {
    const load = data?.loads.find(l => l.id === id);
    if (!load) return;
    setSignoffPhase(phase ?? defaultEvidencePhase(load.status));
    setSignoffId(id);
  };

  const billing = data?.loads.find((l) => l.id === invoiceLoadId);
  const closeForm = () => {
    setForm(null);
    setLeadId("");
  };
  const addTruck = () => {
    setFleetWanted(trucks.length >= 1);
    setForm("truck");
  };

  const startNew = () => {
    setError("");
    setLeadId("");
    if (!owner) return;
    setForm("load");
  };
  const leads = data && data.leads.length > 0 ? (
    <section className="mt-6" aria-label={t("directLead")}>
      <ul className="grid gap-3 md:grid-cols-2">
        {data.leads.map((lead) => (
          <li key={lead.id}>
            <Card className="h-full border-hd-gold">
              <Badge tone="gold">{t("directLead")} · {t("pending")}</Badge>
              <p className="mt-2 text-[17px] font-semibold">{lead.pickup} → {lead.delivery}</p>
              <p className="text-[14px]">{lead.cargo}</p>
              <p className="mt-1 text-[13px] text-[#F4F1EA]/60">{lead.contactName}</p>
              <div className="mt-1 flex flex-wrap gap-2 text-sm text-hd-gold-hi">
                {lead.phone && <a href={`tel:${lead.phone.replace(/[^\d+]/g, "")}`}>{lead.phone}</a>}
                {lead.email && <a className="break-all" href={`mailto:${encodeURIComponent(lead.email)}`}>{lead.email}</a>}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="bg-gold h-9 rounded-full px-4 text-[13px] font-semibold text-[#0A0C10]" onClick={() => { setLeadId(lead.id); setError(""); setForm("load"); }}>{t("book")}</button>
                <button type="button" className={small} onClick={() => void act({ action: "dismissLead", id: lead.id })}>{t("dismiss")}</button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  ) : null;

  // Shipment creation is a dedicated page, not a narrow drawer. Other
  // drawers (equipment, invoice, card and evidence) retain their workflows.
  if (form === "load" && data && owner) return <ShipmentWorkspace
    key={leadId || "new"} review={preview} snapshot={data} trucks={trucks} single={single} act={act} lang={lang}
    lead={data.leads.find(l => l.id === leadId)} draft={leadId ? null : draft}
    onDraft={leadId ? undefined : updateDraft} draftStored={draftStored} error={error}
    topActions={<><AppearanceButton lang={lang}/><LanguageToggle lang={lang} onChange={onLang}/></>}
    onClose={closeForm}
    onDone={() => {
      if (!leadId) updateDraft(null);
      closeForm();
      setTransportRevision(revision => revision + 1);
      if (view === "dispatch") { setDispatchFilter("active"); setDispatchSearch(""); setTruckFilter(""); setDriverFilter(""); }
      else setView("transports");
    }}
  />;

  return (
    <div className="mx-auto max-w-[1600px] px-4 pb-28 sm:pb-16 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/" aria-label={w("HaulDirect home", "Inicio de HaulDirect")}>
          <Wordmark size="sm" />
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {owner && <button type="button" onClick={startNew} className={cn(small, "bg-gold text-[#0A0C10] sm:hidden")}><Plus className="size-4" />{w("Create Load", "Crear carga")}</button>}
          {data && !preview && (
            <Link to={owner ? "/operator" : "/driver"} className={small}>
              {t(owner ? "requests" : "driverHome")}
            </Link>
          )}
          <button type="button" className={small} onClick={() => setCardOpen(true)} disabled={!data}>
            <QrCode className="size-4" /> {t("myCard")}
          </button>
          <button type="button" onClick={roadside} className="flex h-9 items-center gap-1.5 rounded-full border border-red-400/50 bg-red-500/10 px-3 text-sm font-bold text-red-300"><ShieldAlert className="size-4"/>SOS</button>
          {owner && <AppearanceButton lang={lang} />}
          <LanguageToggle lang={lang} onChange={onLang} />
          <button type="button" onClick={() => { if (user && !preview) writeDraft(user.uid, null); onSignOut(); }} aria-label={t("signOut")} className={small}>
            <LogOut className="size-4" />
          </button>
        </div>
      </header>

      {preview && <div className="mt-4 space-y-2 rounded-lg border border-hd-gold/30 bg-hd-gold/10 p-3 text-sm font-semibold text-hd-gold-hi"><p role="status">{w("BUILDER PREVIEW · Test data only. No Firebase access, emails, or live dispatch. Changes reset when you leave.", "VISTA DE CONSTRUCCIÓN · Solo datos de prueba. Sin acceso a Firebase, correo ni despacho real.")}</p><div className="flex flex-wrap items-center justify-between gap-2 border-t border-hd-gold/20 pt-2"><span>{owner?w("Operator preview","Vista de operador"):w("Driver preview: ","Vista de conductor: ")+previewProfile?.name}</span>{owner?<button type="button" className={small} onClick={()=>navigateView("drivers")}>{w("Drivers & test sign-in","Conductores y acceso de prueba")}</button>:<button type="button" className={small} onClick={()=>switchPreviewActor(OWNER_DRIVER)}>{w("Return to operator","Volver a operador")}</button>}</div></div>}
      {!data ? (
        <div className="grid min-h-[50vh] place-items-center text-center">
          {query.isError ? (
            <div>
              <p className="text-[15px] text-[#F4F1EA]/70">{query.error.message}</p>
              <button type="button" className={cn(small, "mt-4")} onClick={() => void query.refetch()}>
                {t("retry")}
              </button>
            </div>
          ) : (
            <Loader2 className="size-7 animate-spin text-hd-gold" />
          )}
        </div>
      ) : (
        <main className="lg:grid lg:grid-cols-[210px_minmax(0,1fr)] lg:items-start lg:gap-5">
          <WorkspaceNav view={view} onView={navigateView} onNew={startNew} owner={owner} lang={lang} requests={data.leads.length} />
          <div className="min-w-0">
          {error && view !== "dispatch" && <p role="alert" className="mt-4 rounded-xl border border-[#E5484D]/50 bg-[#E5484D]/10 p-3 text-sm">{error}</p>}
          {owner && !draftStored && draft && <p role="status" className="mt-3 text-sm text-[#F4F1EA]/70">{workspaceLabel(lang,"Draft is in memory only. Browser storage is unavailable.","El borrador está solo en memoria.")}</p>}
          {view === "home" && (owner ? <WorkspaceHome review={preview} data={data} lang={lang} onView={navigateView} onNew={startNew} onCard={() => setCardOpen(true)} onSignoff={openEvidence} /> : <DriverHome data={data} lang={lang} onView={navigateView} onEvidence={openEvidence} onAdvance={act} busyId={busyId} />)}
          {view === "transports" && <WorkspaceTransports key={transportRevision} data={data} lang={lang} draft={owner?draft:null} onNew={startNew} onDiscard={() => { if (window.confirm(workspaceLabel(lang,"Discard this unfinished transport?","¿Descartar este borrador?"))) updateDraft(null); }} onSignoff={openEvidence} onInvoice={setInvoiceLoadId} onView={navigateView} />}
          {view === "directory" && owner && <WorkspaceDirectory data={data} lang={lang} onInvoice={setInvoiceLoadId} />}
          {view === "messages" && <section className="mt-5"><h1 className="text-3xl font-black">{w("Messages","Mensajes")}</h1><FleetMessaging key={data.me.driverId} data={data} user={user} preview={preview} lang={lang} previewMessages={previewMessages} onPreviewMessages={setPreviewMessages}/>{owner&&<WorkspaceMessages review={preview} data={data} lang={lang}>{leads}</WorkspaceMessages>}</section>}
          {view === "road" && <RoadWorkspace sosOpen={roadSos} onSosOpen={setRoadSos} data={data} lang={lang} review={preview} onNew={startNew} onDispatch={()=>navigateView("dispatch")}/>}
          {view === "more" && <WorkspaceMore onSos={roadside} data={data} lang={lang} onView={navigateView} onCard={()=>setCardOpen(true)}/>}
          {view === "drivers" && owner && <DriverRoster data={data} review={preview} profiles={previewProfiles} lang={lang} onSave={(details,id)=>{if(preview&&owner)setPreviewProfiles(savePreviewDriver(previewProfiles,details,id));}} onActive={(id,active)=>{if(preview&&owner)setPreviewProfiles(old=>old.map(p=>p.id===id?{...p,active}:p));}} onEnter={switchPreviewActor}/>}
          {view === "profile" && (previewProfile ? <PreviewDriverProfile profile={previewProfile} lang={lang} onAvailable={available=>setPreviewProfiles(old=>old.map(p=>p.id===previewActor?{...p,available}:p))}/> : <WorkspaceProfile review={preview} data={data} lang={lang} email={user?.email || ""} onCard={() => setCardOpen(true)} />)}
          {view === "dispatch" && <>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-[28px] font-bold tracking-tight sm:text-[32px]">{owner ? (preview ? w("Preview Operations","Operaciones de prueba") : w("Live Operations", "Operaciones")) : t("myLoads")}</h1>
              <p className="mt-0.5 text-sm text-[#C7CCD3]/75">{owner ? (fleet ? w("Fleet dispatch", "Despacho de flota") : w("Owner-operator dispatch", "Despacho de propietario-operador")) : w("Assigned transports", "Transportes asignados")}</p>
            </div>
            {owner && <GoldButton onClick={startNew} className="h-auto min-h-12 w-full rounded-lg px-5 py-3 text-base shadow-none sm:w-auto"><Plus className="size-5" />{w("Create Shipment / Load", "Crear envío / carga")}</GoldButton>}
          </div>
          {error && <p role="alert" className="mt-4 rounded-xl border border-[#E5484D]/50 bg-[#E5484D]/10 px-4 py-3 text-sm">{error}</p>}
          <DispatchControls lang={lang} counts={counts} filter={dispatchFilter} onFilter={setDispatchFilter} layout={dispatchLayout} onLayout={setDispatchLayout} />
          <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_270px] 2xl:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0">
              <Card className="rounded-xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold">{w("Shipment board", "Panel de transportes")}</h2>
                  <span className="text-xs tabular-nums text-[#C7CCD3]/75">{visibleLoads.length} / {loads.length} {w("transports", "transportes")}</span>
                </div>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <label className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#C7CCD3]/70" />
                    <TextInput aria-label={w("Search transports", "Buscar transportes")} placeholder={w("Reference, city, VIN, cargo…", "Referencia, ciudad, VIN, carga…")} className="h-10 pl-9 text-sm" value={dispatchSearch} onChange={(e) => setDispatchSearch(e.target.value)} />
                  </label>
                  {owner && fleet && <>
                    <SelectInput aria-label={t("truck")} className="h-10 text-sm sm:max-w-[145px]" value={truckFilter} onChange={(e) => setTruckFilter(e.target.value)}>
                      <option value="">{t("allTrucks")}</option>
                      {trucks.map((u) => <option key={u.id} value={u.id}>#{u.unitNumber}</option>)}
                    </SelectInput>
                    <SelectInput aria-label={t("driver")} className="h-10 text-sm sm:max-w-[145px]" value={driverFilter} onChange={(e) => setDriverFilter(e.target.value)}>
                      <option value="">{t("allDrivers")}</option>
                      <DriverOptions snapshot={data} t={t} />
                    </SelectInput>
                  </>}
                </div>
              </Card>
              {dispatchFilter !== "delivered" && <LoadPresentation title={t("board")} loads={active} snapshot={data} fleet={fleet} t={t} act={act} busyId={busyId} onSignoff={openEvidence} onInvoice={setInvoiceLoadId} onEdit={load=>{setError("");setEditingLoad(load);}} lang={lang} emptyMessage={dispatchSearch || dispatchFilter !== "active" && dispatchFilter !== "all" ? w("No transports match this filter.", "No hay transportes que coincidan con este filtro.") : t("noLoads")} onNew={owner && !loads.length ? startNew : undefined} />}
              {(done.length > 0 || dispatchFilter === "delivered") && <LoadPresentation title={t("delivered_list")} loads={done} snapshot={data} fleet={fleet} t={t} act={act} busyId={busyId} onSignoff={openEvidence} onInvoice={setInvoiceLoadId} onEdit={load=>{setError("");setEditingLoad(load);}} lang={lang} emptyMessage={w("No delivered transports match this view.", "No hay transportes entregados en esta vista.")} />}
              {leads}
            </div>
            <aside className="flex min-w-0 flex-col gap-4" aria-label={w("Dispatch overview and equipment", "Resumen de despacho y equipo")}>
              <DispatchAttention lang={lang} loads={overdueLoads} today={today} onOpen={openEvidence} onFilter={() => {setDispatchSearch(""); setDispatchFilter("overdue");}} />
              {owner && (
                <Card className="rounded-xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-base font-bold"><Truck className="size-4 text-hd-gold-hi" />{fleet ? w("Fleet & equipment", "Flota y equipo") : w("My equipment", "Mi equipo")}</h2>
                    <span className="text-xs font-semibold tabular-nums text-hd-gold-hi">{trucks.length} {w(trucks.length === 1 ? "truck" : "trucks", trucks.length === 1 ? "camión" : "camiones")}</span>
                  </div>
                  {trucks.length === 0 ? <p className="mt-3 text-sm text-[#C7CCD3]/75">{w("Create a shipment now. Add your truck before dispatching.", "Crea un envío ahora. Agrega tu camión antes de despacharlo.")}</p> : (
                    <ul className="mt-3 divide-y divide-hd-gold/15">
                      {data.units.map((u) => (
                        <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                          <div className="min-w-0"><p className="text-sm font-semibold">{t(u.kind)} #{u.unitNumber}</p><p className="break-words text-xs text-[#C7CCD3]/70">{u.specs || "—"}</p></div>
                          <UnitStatus unit={u} t={t} act={act} busy={busyId === u.id} />
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className={small} onClick={addTruck}><Plus className="size-4" />{t("addTruck")}</button>
                    {trucks.length > 0 && <button type="button" className={small} onClick={() => setForm("trailer")}><Plus className="size-4" />{t("trailer")}</button>}
                  </div>
                  {fleet && trucks.length < 2 && !data.drivers.length && <button type="button" onClick={() => {setFleetWanted(false); setTruckFilter(""); setDriverFilter("");}} className="mt-3 text-xs font-semibold text-hd-gold-hi underline">{t("backToRig")}</button>}
                </Card>
              )}
              {owner && data.kpis && <Card className="rounded-xl p-4">
                <h2 className="text-base font-bold">{w("Business overview", "Resumen del negocio")}</h2>
                <dl className="mt-3 divide-y divide-hd-gold/15">
                  <Kpi label={t("availableTrucks")} value={String(data.kpis.availableTrucks)} />
                  <Kpi label={t("gross30")} value={money(data.kpis.gross30Cents)} />
                  <Kpi label={t("avgRpm")} value={data.kpis.avgRatePerMileCents ? money(data.kpis.avgRatePerMileCents, 2) : "—"} />
                </dl>
              </Card>}
            </aside>
          </div>
          </>}
          <Drawer open={form === "truck" || form === "trailer"} title={t("addUnit")} onClose={closeForm}>
            {error && <p role="alert" className="mb-3 text-[14px] font-medium text-[#E5484D]">{error}</p>}
            {(form === "truck" || form === "trailer") && <UnitForm key={form} snapshot={data} kind={form} t={t} act={act} onDone={closeForm} />}
          </Drawer>
          <Drawer open={Boolean(editingLoad && owner)} title={w("Edit shipment","Editar envío")} onClose={()=>{if(busyId && busyId===editingLoad?.id)return;setEditingLoad(null);setError("");}}>
            {editingLoad && owner && <DispatchEditForm key={editingLoad.id} load={editingLoad} lang={lang} act={act} onDone={()=>setEditingLoad(null)}/>}
            {editingLoad && error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
          </Drawer>
          <Drawer open={Boolean(billing)} title={t("invoice")} onClose={() => setInvoiceLoadId("")}>
            {error && <p role="alert" className="mb-3 text-[14px] font-medium text-[#E5484D]">{error}</p>}
            {billing && preview && <p>Invoice sending and payment records require a connected operator account.</p>}
            {billing && user && !preview && <InvoicePanel key={billing.id} load={billing} data={data} t={t} lang={lang} act={act} />}
          </Drawer>
          <Drawer open={cardOpen} title={t("myCard")} onClose={() => setCardOpen(false)}>
            {error && <p role="alert" className="mb-3 text-[14px] font-medium text-[#E5484D]">{error}</p>}
            {cardOpen && preview && <p>The live business card requires a connected operator account.</p>}
            {cardOpen && user && !preview && <CardPanel data={data} user={user} t={t} lang={lang} act={act} onSnapshot={apply} />}
          </Drawer>
          <Drawer open={Boolean(signing)} title={w("Inspection photos & signatures", "Fotos de inspección y firmas")} onClose={() => setSignoffId("")}>
            {signing && (
              <div className="flex flex-col gap-4">
                <p className="text-[14px] text-[#F4F1EA]/60">
                  {signing.reference} · {signing.originCity}, {signing.originState} → {signing.destCity}, {signing.destState}
                </p>
                {(signing.originStreet || signing.destStreet || signing.transportNotes || signing.vin || signing.shipmentKind === "freight") && <Card className="text-sm">
                  {signing.vin && <p className="font-mono text-hd-gold-hi">{signing.vin}</p>}
                  {signing.shipmentKind === "freight" && <div><p className="font-semibold">{signing.commodity}</p><p className="text-[#C7CCD3]">{freightSummary(signing, lang)}</p></div>}
                  <p className="mt-2 font-semibold">{t("pickup")}</p><p className="text-[#C7CCD3]">{[signing.originBusiness,signing.originStreet,signing.originCity,signing.originState,signing.originZip].filter(Boolean).join(", ")}</p>
                  {(signing.originContactName || signing.originContactPhone) && <p>{signing.originContactName} {signing.originContactPhone && <a className="text-hd-gold-hi" href={`tel:${signing.originContactPhone.replace(/[^\d+]/g,"")}`}>{signing.originContactPhone}</a>}</p>}
                  <p className="mt-2 font-semibold">{t("delivery")}</p><p className="text-[#C7CCD3]">{[signing.destBusiness,signing.destStreet,signing.destCity,signing.destState,signing.destZip].filter(Boolean).join(", ")}</p>
                  {(signing.destContactName || signing.destContactPhone) && <p>{signing.destContactName} {signing.destContactPhone && <a className="text-hd-gold-hi" href={`tel:${signing.destContactPhone.replace(/[^\d+]/g,"")}`}>{signing.destContactPhone}</a>}</p>}
                  {signing.transportNotes && <p className="mt-3 whitespace-pre-wrap text-[#C7CCD3]">{signing.transportNotes}</p>}
                </Card>}
                <EvidenceActions load={signing} lang={lang} selectedPhase={signoffPhase} onOpen={openEvidence} />
                {(user || preview) && <SignoffSection key={`${data.me.driverId}-${signing.id}-${signoffPhase}`} user={user} previewEvidence={preview ? {upload:uploadPreviewEvidence,read:readPreviewEvidence} : undefined} load={signing} phase={signoffPhase} t={t} lang={lang} onSnapshot={apply} />}
                {error && <p role="alert" className="text-sm font-semibold text-[#E5484D]">{error}</p>}
                {requiredEvidenceForAdvance(signing.status) === signoffPhase && <GoldButton type="button" disabled={!phaseComplete(signing[signoffPhase]) || busyId === signing.id} loading={busyId === signing.id} onClick={async () => {
                  if (await act({ action: "advance", id: signing.id, from: signing.status })) setSignoffId("");
                }}>{t(signoffPhase === "pickup" ? "next_en_route" : "next_in_transit")}</GoldButton>}
              </div>
            )}
          </Drawer>
          </div>
        </main>
      )}
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-2 py-2.5"><dt className="text-xs font-medium text-[#C7CCD3]/75">{label}</dt><dd className="text-lg font-bold tabular-nums text-hd-gold-hi">{value}</dd></div>;
}

function UnitStatus({ unit, t, act, busy }: { unit: FleetUnit; t: T; act: Act; busy: boolean }) {
  const shop = unit.status === "maintenance";
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Badge tone={shop ? "danger" : unit.onLoad ? "gold" : "success"}>{t(shop ? "maintenance" : unit.onLoad ? "onLoad" : "available")}</Badge>
      <button
        type="button"
        className={small}
        disabled={busy}
        onClick={() => void act({ action: "unitStatus", id: unit.id, status: shop ? "available" : "maintenance" })}
      >
        {t(shop ? "toAvailable" : "toShop")}
      </button>
    </span>
  );
}

type LoadPresentationProps = {
  title: string;
  loads: FleetLoad[];
  snapshot: FleetSnapshot;
  fleet: boolean;
  t: T;
  act: Act;
  busyId: string;
  onSignoff: OpenEvidence;
  onInvoice: (id: string) => void;
  onEdit: (load: FleetLoad) => void;
  lang: Lang;
  emptyMessage: string;
  onNew?: () => void;
};

function DispatchControls({ lang, counts, filter, onFilter, layout, onLayout }: {
  lang: Lang;
  counts: Record<DispatchFilter, number>;
  filter: DispatchFilter;
  onFilter: (filter: DispatchFilter) => void;
  layout: "cards" | "table";
  onLayout: (layout: "cards" | "table") => void;
}) {
  const w = (en: string, es: string) => workspaceLabel(lang, en, es);
  const labels: Record<DispatchFilter, string> = {
    all: w("All transports", "Todos"), active: w("Active loads", "Cargas activas"),
    pickup_today: w("Pickups today", "Recogidas hoy"), in_transit: w("In transit", "En tránsito"),
    delivery_today: w("Deliveries today", "Entregas hoy"), overdue: w("Past due", "Atrasadas"), delivered: w("Delivered", "Entregadas"),
  };
  const icons = {all: ClipboardList, active: Truck, pickup_today: CalendarDays, in_transit: ArrowRight, delivery_today: PackageCheck, overdue: AlertTriangle, delivered: CircleCheck};
  const tones: Record<DispatchFilter, string> = {all:"text-hd-gold-hi",active:"text-sky-300",pickup_today:"text-amber-300",in_transit:"text-emerald-300",delivery_today:"text-teal-300",overdue:"text-red-300",delivered:"text-emerald-300"};
  return <section aria-label={w("Dispatch board filters", "Filtros de despacho")} className="mt-4 rounded-xl border border-hd-gold/25 bg-[#141A24] p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-bold">{w("Today's Operations", "Operaciones de hoy")}</h2>
      <div className="flex rounded-lg border border-hd-gold/25 p-0.5" role="group" aria-label={w("Transport layout", "Vista de transportes")}>
        {(["cards", "table"] as const).map((option) => {
          const Icon = option === "cards" ? LayoutGrid : List;
          return <button key={option} type="button" aria-pressed={layout === option} onClick={() => onLayout(option)} className={cn("flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold", layout === option ? "bg-hd-gold/20 text-hd-gold-hi" : "text-[#C7CCD3]/75")}><Icon className="size-4" />{option === "cards" ? w("Cards", "Tarjetas") : w("Table", "Tabla")}</button>;
        })}
      </div>
    </div>
    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7" role="group" aria-label={w("Filter transports by status", "Filtrar transportes por estado")}>
      {DISPATCH_FILTERS.map((key) => {
        const Icon = icons[key];
        return <button key={key} type="button" aria-pressed={filter === key} onClick={() => onFilter(filter === key ? "all" : key)} className={cn("flex min-h-[56px] min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-hd-gold", filter === key ? "border-hd-gold bg-hd-gold/15" : "border-hd-gold/15 bg-[#0A0C10]/45 hover:border-hd-gold/45")}>
          <Icon className={cn("size-4 shrink-0", tones[key])} />
          <span className="min-w-0"><span className={cn("block text-xl font-bold leading-none tabular-nums", tones[key])}>{counts[key]}</span><span className="mt-1 block text-[11px] font-semibold leading-tight text-[#C7CCD3]">{labels[key]}</span></span>
        </button>;
      })}
    </div>
  </section>;
}

function DispatchAttention({ lang, loads, today, onOpen, onFilter }: { lang: Lang; loads: FleetLoad[]; today: string; onOpen: (id: string) => void; onFilter: () => void }) {
  const w = (en: string, es: string) => workspaceLabel(lang, en, es);
  return <Card className="rounded-xl p-4">
    <div className="flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-base font-bold"><AlertTriangle className="size-4 text-amber-300" />{w("Needs attention", "Requiere atención")}</h2>
      <Badge tone={loads.length ? "danger" : "success"}>{loads.length}</Badge>
    </div>
    {loads.length ? <>
      <ul className="mt-3 divide-y divide-hd-gold/15">
        {loads.slice(0, 5).map((load) => {
          const reason = dispatchOverdueReason(load, today);
          return <li key={load.id}>
            <button type="button" onClick={() => onOpen(load.id)} className="flex w-full items-center justify-between gap-2 py-3 text-left hover:text-hd-gold-hi">
              <span className="min-w-0"><span className="block break-all text-xs font-semibold text-red-300">{reason === "pickup" ? w("Pickup past due", "Recogida atrasada") : reason === "delivery" ? w("Delivery past due", "Entrega atrasada") : w("Pickup and delivery past due", "Recogida y entrega atrasadas")}</span><span className="mt-1 block truncate text-sm font-bold">{load.reference} · {vehicleLabel(load)}</span><span className="block text-xs text-[#C7CCD3]/75">{load.originCity} → {load.destCity}</span></span>
              <ArrowRight className="size-4 shrink-0 text-hd-gold-hi" />
            </button>
          </li>;
        })}
      </ul>
      <button type="button" onClick={onFilter} className="mt-2 text-sm font-semibold text-hd-gold-hi underline">{w("View all past-due transports", "Ver todos los transportes atrasados")}</button>
    </> : <div className="mt-4 flex items-center gap-2 rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-300"><CircleCheck className="size-5 shrink-0" />{w("No past-due transports", "No hay transportes atrasados")}</div>}
  </Card>;
}

const MILESTONE_LABELS: Record<LoadStatus, [string, string]> = {
  booked: ["Booked", "Reservada"], en_route: ["To pickup", "A recoger"],
  in_transit: ["In transit", "En tránsito"], delivered: ["Delivered", "Entregada"],
};
function LoadMilestones({ load, lang }: { load: FleetLoad; lang: Lang }) {
  const w = (en: string, es: string) => workspaceLabel(lang, en, es);
  return <div className="mt-3" aria-label={w("Transport milestones", "Etapas del transporte")}>
    <ol className="grid grid-cols-4 gap-1">
      {dispatchMilestones(load.status).map(({ status, phase }) => <li key={status} aria-current={phase === "current" ? "step" : undefined} className="min-w-0">
        <div className={cn("h-1.5 rounded-full", phase === "complete" ? "bg-emerald-400" : phase === "current" ? "bg-hd-gold" : "bg-[#C7CCD3]/20")} />
        <span className={cn("mt-1.5 block text-[10px] leading-tight", phase === "complete" ? "text-emerald-300" : phase === "current" ? "font-bold text-hd-gold-hi" : "text-[#C7CCD3]/65")}>{MILESTONE_LABELS[status][lang === "en" ? 0 : 1]}</span>
      </li>)}
    </ol>

  </div>;
}

function LoadAssignment({ load, snapshot, fleet, t, act }: { load: FleetLoad; snapshot: FleetSnapshot; fleet: boolean; t: T; act: Act }) {
  const owner = snapshot.me.role === "owner";
  const trucks = snapshot.units.filter((u) => u.kind === "truck");
  const unitNumber = (id: string) => snapshot.units.find((u) => u.id === id)?.unitNumber ?? "—";
  return (owner && fleet && load.status !== "delivered" ? (
                      <div className="flex w-40 flex-col gap-1.5">
                        <SelectInput
                          aria-label={`${t("truck")} ${load.reference}`}
                          className={compactSelect}
                          value={load.truckId}
                          onChange={(e) => void act({ action: "assign", id: load.id, truckId: e.target.value, driverId: load.driverId })}
                        >
                          {trucks.map((u) => (
                            <option key={u.id} value={u.id} disabled={u.status === "maintenance" && u.id !== load.truckId}>
                              #{u.unitNumber}
                            </option>
                          ))}
                        </SelectInput>
                        <SelectInput
                          aria-label={`${t("driver")} ${load.reference}`}
                          className={compactSelect}
                          value={load.driverId}
                          onChange={(e) => void act({ action: "assign", id: load.id, truckId: load.truckId, driverId: e.target.value })}
                        >
                          <DriverOptions snapshot={snapshot} t={t} />
                        </SelectInput>
                      </div>
                    ) : (
                      <>
                        <p>#{unitNumber(load.truckId)}</p>
                        <p className="text-[12px] text-[#F4F1EA]/55">{driverName(snapshot, load.driverId, t)}</p>
                      </>
                    ));
}
export function LoadActions({ load, owner, t, lang, act, busyId, onSignoff, onInvoice }: {
  load: FleetLoad;
  owner: boolean;
  t: T;
  lang: Lang;
  act: Act;
  busyId: string;
  onSignoff: OpenEvidence;
  onInvoice: (id: string) => void;
}) {
  const missing = missingEvidenceForAdvance(load);
  const w = (en: string, es: string) => workspaceLabel(lang, en, es);
  return <div className="flex flex-col items-stretch gap-2">
    <EvidenceActions load={load} lang={lang} onOpen={onSignoff} />
    {load.status !== "delivered" && (
      <button type="button" disabled={busyId === load.id}
        onClick={() => missing ? onSignoff(load.id, missing) : void act({ action: "advance", id: load.id, from: load.status })}
        className="bg-gold min-h-11 rounded-lg px-3 py-2 text-sm font-semibold text-[#0A0C10] active:scale-95 disabled:opacity-50">
        {missing === "pickup" ? w("Complete pickup evidence", "Completar evidencia de recogida") : missing === "delivery" ? w("Complete delivery evidence", "Completar evidencia de entrega") : t(`next_${load.status}`)}
      </button>
    )}
    {owner && <button type="button" className={small} onClick={() => onInvoice(load.id)}><ReceiptText className="size-4" />{t("invoice")}</button>}
  </div>;
}
function LoadCards({ title, loads, snapshot, fleet, t, act, busyId, onSignoff, onInvoice, onEdit, lang, emptyMessage, onNew }: LoadPresentationProps) {
  const owner = snapshot.me.role === "owner";
  return (
    <section className="mt-4" aria-label={title}>
      <h2 className="text-[17px] font-semibold">{title}</h2>
      {loads.length === 0 ? (
        <Card className="mt-3 flex min-h-[180px] flex-col items-center justify-center rounded-xl text-center"><ClipboardList className="size-8 text-hd-gold-hi" /><p className="mt-3 text-sm text-[#C7CCD3]/75">{emptyMessage}</p>{onNew && <button type="button" className={cn(small, "mt-3")} onClick={onNew}><Plus className="size-4" />{workspaceLabel(lang,"Create Shipment / Load","Crear envío / carga")}</button>}</Card>
      ) : (
        <div className="mt-3 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr))]">
          {loads.map((load) => (
            <Card key={load.id} className="flex h-full min-w-0 flex-col rounded-xl p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="break-all font-mono text-xs font-semibold text-hd-gold-hi">{load.reference}</p>
                <div className="flex flex-wrap items-center gap-2"><EditShipmentButton load={load} owner={owner} lang={lang} onEdit={()=>onEdit(load)}/><Badge tone={load.status === "delivered" ? "success" : load.status === "booked" ? "silver" : "gold"}>{t(load.status)}</Badge></div>
              </div>
              <h3 className="mt-2 break-words text-lg font-bold">{vehicleLabel(load)}</h3>
              <p className="mt-1 break-all font-mono text-xs text-[#F4F1EA]/55">{load.shipmentKind === "freight" ? freightSummary(load, lang) || t(load.equipment) : load.vin || t(load.equipment)}</p>
              <div className="mt-4 grid gap-3 rounded-[14px] border border-hd-gold/15 bg-[#0A0C10]/30 p-3">
                <div><p className="text-xs font-semibold text-hd-gold-hi">{t("pickup")}</p><p className="break-words font-semibold">{[load.originCity, load.originState].filter(Boolean).join(", ") || "—"}</p><p className="text-xs text-[#F4F1EA]/60">{load.pickupDate || "—"} {load.pickupStart}{load.pickupEnd && `–${load.pickupEnd}`}</p></div>
                <div className="border-t border-hd-gold/15 pt-3"><p className="text-xs font-semibold text-hd-gold-hi">{t("delivery")}</p><p className="break-words font-semibold">{[load.destCity, load.destState].filter(Boolean).join(", ") || "—"}</p><p className="text-xs text-[#F4F1EA]/60">{load.deliveryDate || "—"} {load.deliveryStart}{load.deliveryEnd && `–${load.deliveryEnd}`}</p></div>
              </div>
              <LoadMilestones load={load} lang={lang} />
              {owner && <div className="mt-3 grid grid-cols-2 gap-2 rounded-[12px] bg-[#0A0C10]/30 p-3 text-sm tabular-nums">
                <div><p className="text-xs text-[#F4F1EA]/60">{t("rate")}</p><p className="font-bold text-hd-gold-hi">{money(load.rateCents)}</p></div>
                <div><p className="text-xs text-[#F4F1EA]/60">{t("perMile")}</p><p className="font-bold">{money(ratePerMileCents(load), 2)}</p></div>
                <div><p className="text-xs text-[#F4F1EA]/60">{t("loadedMiles")}</p><p>{load.loadedMiles}</p></div>
                <div><p className="text-xs text-[#F4F1EA]/60">{t("deadheadMiles")}</p><p>{load.deadheadMiles}</p></div>
              </div>}
              <div className="mt-3 text-sm">
                <p className="mb-1 text-xs text-[#F4F1EA]/60">{t("truck")} / {t("driver")}</p>
                <LoadAssignment load={load} snapshot={snapshot} fleet={fleet} t={t} act={act} />
              </div>
              {snapshot.invoices.filter((i) => i.id === load.invoiceId).map((i) => <p key={i.id} className="mt-2"><InvoiceBadge invoice={i} t={t} /></p>)}
              <div className="mt-auto pt-4">
                <LoadActions load={load} owner={owner} t={t} lang={lang} act={act} busyId={busyId} onSignoff={onSignoff} onInvoice={onInvoice} />
              </div>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

function LoadTable({
  title,
  loads,
  snapshot,
  fleet,
  t,
  act,
  busyId,
  onSignoff,
  onInvoice,
  onEdit,
  emptyMessage,
  onNew,
  lang,
}: LoadPresentationProps) {
  const owner = snapshot.me.role === "owner";
  const cell = "py-3 pr-4 align-top";
  const head: ReactNode[] = [t("route"), t("cargo"), t("truck"), ...(owner ? [t("rate")] : []), t("status"), ""];
  return (
    <Card className="mt-4 rounded-xl p-4">
      <h2 className="text-[17px] font-semibold">{title}</h2>
      {loads.length === 0 ? (
        <div className="mt-3"><p className="text-sm text-[#C7CCD3]/75">{emptyMessage}</p>{onNew && <button type="button" className={cn(small,"mt-3")} onClick={onNew}><Plus className="size-4" />{workspaceLabel(lang,"Create Shipment / Load","Crear envío / carga")}</button>}</div>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-[14px]">
            <thead className="text-[12px] uppercase tracking-wider text-[#F4F1EA]/45">
              <tr>
                {head.map((h, i) => (
                  <th key={i} className="py-2 pr-4">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-hd-gold/15">
              {loads.map((load) => (
                <tr key={load.id}>
                  <td className={cell}>
                    <p className="font-semibold">
                      {load.originCity}, {load.originState} → {load.destCity}, {load.destState}
                    </p>
                    <p className="text-[12px] text-[#F4F1EA]/55">
                      {load.reference} · {load.pickupDate} {load.pickupStart}
                      {load.pickupEnd && `–${load.pickupEnd}`} → {load.deliveryDate} {load.deliveryStart}
                      {load.deliveryEnd && `–${load.deliveryEnd}`}
                    </p>
                     <div className="mt-2"><EditShipmentButton load={load} owner={owner} lang={lang} onEdit={()=>onEdit(load)}/></div>
                  </td>
                  <td className={cell}>
                    <p>{[load.year, load.make, load.model].filter(Boolean).join(" ") || load.commodity || "—"}</p>
                    <p className="font-mono text-[12px] text-[#F4F1EA]/55">{load.shipmentKind === "freight" ? freightSummary(load, lang) || t(load.equipment) : load.vin || t(load.equipment)}</p>
                  </td>
                  <td className={cell}>
                    <LoadAssignment load={load} snapshot={snapshot} fleet={fleet} t={t} act={act} />
                  </td>
                  {owner && (
                    <td className={cn(cell, "tabular-nums")}>
                      <p className="font-semibold">{money(load.rateCents)}</p>
                      <p className="text-[12px] text-[#F4F1EA]/55">
                        {money(ratePerMileCents(load), 2)}/mi
                      </p>
                    </td>
                  )}
                  <td className={cell}>
                    <Badge tone={load.status === "delivered" ? "success" : load.status === "booked" ? "silver" : "gold"}>{t(load.status)}</Badge>
                    {snapshot.invoices
                      .filter((i) => i.id === load.invoiceId)
                      .map((i) => (
                        <p key={i.id} className="mt-1.5">
                          <InvoiceBadge invoice={i} t={t} />
                        </p>
                      ))}
                  </td>
                  <td className={cn(cell, "pr-0")}>
                    <LoadActions load={load} owner={owner} t={t} lang={lang} act={act} busyId={busyId} onSignoff={onSignoff} onInvoice={onInvoice} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

