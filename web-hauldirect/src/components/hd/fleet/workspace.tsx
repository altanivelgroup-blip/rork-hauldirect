import { Link } from "@tanstack/react-router";
import { CalendarDays, ChevronRight, ContactRound, FileSignature, Home, Layers, MessageSquare, Plus, QrCode, Truck, UserRound, Search, Mail, Phone, CheckCircle2, Wrench, Radio, Users, Inbox, LayoutDashboard, PackagePlus, Activity, FileText, BarChart3, Bell, ShieldCheck, Settings, LogOut, Menu, CircleCheck } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { EvidenceActions } from "@/components/hd/fleet/evidence";
import type { OpenEvidence } from "@/components/hd/fleet/evidence";
import { Badge, Card, GoldButton } from "@/components/hd/brand";
import { TextInput } from "@/components/hd/fields";
import { Sheet, SheetTrigger, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import type { FleetLoad, FleetSnapshot, FleetUnit } from "@/lib/fleet";
import { translate } from "@/lib/fleet-i18n";
import type { Lang } from "@/lib/fleet-i18n";
import { directoryOf, vehicleLabel, workspaceLabel } from "@/lib/transport-workspace";
import type { TransportDraft } from "@/lib/transport-workspace";
import { cn } from "@/lib/utils";

export type WorkspaceView = "home" | "transports" | "dispatch" | "tracking" | "maintenance" | "messages" | "directory" | "profile" | "delivered" | "documents" | "analytics" | "notifications" | "invoices";
export type OperatorSection = "requests" | "schedule" | "drivers";
export { workspaceLabel } from "@/lib/transport-workspace";
const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-hd-gold/40 px-4 text-sm font-semibold text-hd-gold-hi active:scale-[.98]";
// Port of the owner's Shipper Center Sidebar/AppShell navigation structure.
// Keep the driver navigation independent; operator menu destinations use HaulDirect only.
const driverTabs = [
  { key: "home", icon: Home, en: "Home", es: "Inicio" },
  { key: "transports", icon: Layers, en: "Transports", es: "Transportes" },
  { key: "dispatch", icon: Truck, en: "Dispatch", es: "Despacho" },
  { key: "tracking", icon: Radio, en: "Tracking", es: "Seguimiento" },
  { key: "messages", icon: MessageSquare, en: "Messages", es: "Mensajes" },
  { key: "profile", icon: UserRound, en: "Profile", es: "Perfil" },
] as const;

const ownerNav = [
  { key: "dispatch", icon: LayoutDashboard, en: "Dashboard", es: "Panel", group: "operations" },
  { key: "create", icon: PackagePlus, en: "Create Shipment", es: "Crear envío", group: "operations" },
  { key: "transports", icon: Activity, en: "Active Loads", es: "Cargas activas", group: "operations" },
  { key: "delivered", icon: CircleCheck, en: "Delivered", es: "Entregados", group: "operations" },
  { key: "tracking", icon: Radio, en: "Tracking Center", es: "Centro de seguimiento", group: "operations" },
  { key: "messages", icon: MessageSquare, en: "Messages", es: "Mensajes", group: "operations" },
  { key: "requests", icon: Inbox, en: "Requests", es: "Solicitudes", group: "operations", to: "/operator" },
  { key: "schedule", icon: CalendarDays, en: "Schedule", es: "Agenda", group: "operations", to: "/operator/schedule" },
  { key: "documents", icon: FileText, en: "BOL Documents", es: "Documentos BOL", group: "insights" },
  { key: "directory", icon: ContactRound, en: "Customer Directory", es: "Directorio de clientes", group: "insights" },
  { key: "analytics", icon: BarChart3, en: "Analytics", es: "Análisis", group: "insights" },
  { key: "maintenance", icon: Wrench, en: "Maintenance", es: "Mantenimiento", group: "insights" },
  { key: "notifications", icon: Bell, en: "Notifications", es: "Notificaciones", group: "account" },
  { key: "invoices", icon: ShieldCheck, en: "Invoices & Payment Terms", es: "Facturas y pagos", group: "account" },
  { key: "drivers", icon: Users, en: "Team / Drivers", es: "Equipo / conductores", group: "account", to: "/operator/drivers" },
  { key: "profile", icon: Settings, en: "Profile & Settings", es: "Perfil y configuración", group: "account" },
  { key: "home", icon: Home, en: "Carrier Home", es: "Inicio del transportista", group: "account" },
] as const;
const groups = [
  { key: "operations", en: "Operations", es: "Operaciones" },
  { key: "insights", en: "Insights", es: "Información" },
  { key: "account", en: "Account", es: "Cuenta" },
] as const;
const views: readonly WorkspaceView[] = ["home","transports","dispatch","tracking","maintenance","messages","directory","profile","delivered","documents","analytics","notifications","invoices"];
export function parseWorkspaceView(value: unknown): WorkspaceView | undefined {
  return views.find(view => view === value);
}
export function isOwnerOnlyView(view: WorkspaceView | undefined) {
  return view === "maintenance" || view === "directory" || view === "documents" || view === "analytics" || view === "notifications" || view === "invoices";
}
type NavProps = { view: WorkspaceView | OperatorSection; onView?: (v: WorkspaceView) => void; onNew?: () => void; owner: boolean; lang: Lang; requests?: number; name?: string; company?: string; onSignOut?: () => void };
export function WorkspaceNav(props: NavProps) {
  return props.owner ? <OwnerSidebar {...props} /> : <DriverWorkspaceNav {...props} />;
}

// The Shipper sidebar is a full-height rail, not a floating card. Its light
// surface, grouped headings, icon rows, selected state and account footer are
// preserved; HaulDirect's own accent and brand replace the Shipper identity.
function OwnerSidebar({ view, onView, onNew, lang, requests = 0, name, company, onSignOut }: NavProps) {
  const w = (en: string, es: string) => workspaceLabel(lang, en, es);
  const [open, setOpen] = useState(false);
  const activeClass = "bg-hd-gold text-[#111827] shadow-sm font-bold";
  const idleClass = "text-[#465365] hover:bg-[#edf1f5]";
  const brand = <><span className="bg-gold grid size-[38px] shrink-0 place-items-center rounded-xl text-[18px] font-black italic tracking-tighter text-[#111827]" aria-hidden>HD</span><span className="min-w-0 flex-1"><strong className="block text-[17px] font-extrabold leading-tight tracking-[-.3px] text-[#111827]">HaulDirect</strong><span className="block truncate text-[11px] font-semibold text-[#64748b]">{company || w("Command Center", "Centro de control")}</span></span></>;
  const renderNav = (mobile: boolean) => <div className="flex h-full min-h-0 flex-col bg-white px-3 py-4 text-[#111827]">
    <div className={cn("mb-1 flex items-center gap-2 px-2 pb-3.5",mobile && "pr-8")}>
      {onView ? <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => { onView("dispatch"); setOpen(false); }}>{brand}</button> : <Link to="/dashboard" className="flex min-w-0 flex-1 items-center gap-3" onClick={() => setOpen(false)}>{brand}</Link>}
    </div>
    <nav aria-label={w("Workspace navigation", "Navegación")} className="min-h-0 flex-1 overflow-y-auto py-1 [scrollbar-width:thin]">
      {groups.map(group => <section key={group.key} className="mb-1.5">
        <p className="px-3 pb-1 pt-2.5 text-[10px] font-extrabold uppercase tracking-[1.4px] text-[#738196]">{group[lang]}</p>
        {ownerNav.filter(item => item.group === group.key).map(item => {
          const selected = item.key === view;
          const cls = cn("relative mb-0.5 flex min-h-[38px] w-full items-center gap-3 rounded-[10px] px-2.5 py-1.5 text-left text-[13.5px] leading-[18px] tracking-[-.1px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-hd-gold", selected ? activeClass : idleClass);
          const content = <>{selected && <span className="absolute -left-3 inset-y-2 w-[3px] rounded-full bg-hd-gold" />}<span className={cn("grid size-[26px] shrink-0 place-items-center rounded-lg",selected && "bg-white/30")}><item.icon className="size-[17px]" /></span><span className="min-w-0 flex-1 font-semibold">{item[lang]}</span>{item.key === "notifications" && requests > 0 && <span className="rounded-full bg-[#e6edf2] px-1.5 text-[10px] font-bold">{requests}</span>}</>;
          const current = selected ? "page" as const : undefined;
          if (item.key === "create") return onNew ? <button key={item.key} type="button" className={cls} onClick={() => { setOpen(false); onNew(); }}>{content}</button> : <Link key={item.key} to="/dashboard" search={{ create: true }} className={cls} onClick={() => setOpen(false)}>{content}</Link>;
          if ("to" in item) return <Link key={item.key} to={item.to} aria-current={current} className={cls} onClick={() => setOpen(false)}>{content}</Link>;
          return onView ? <button key={item.key} type="button" aria-current={current} className={cls} onClick={() => { onView(item.key); setOpen(false); }}>{content}</button> : <Link key={item.key} to="/dashboard" search={{ view: item.key }} aria-current={current} className={cls} onClick={() => setOpen(false)}>{content}</Link>;
        })}
      </section>)}
    </nav>
    <div className="flex items-center gap-2.5 border-t border-[#e0e6ed] px-1.5 pt-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#edf1f5] text-sm font-extrabold text-[#394a60]">{(name || "HD").slice(0,1).toUpperCase()}</span>
      <div className="min-w-0 flex-1"><p className="truncate text-[13px] font-bold">{name || w("Operator","Operador")}</p><p className="truncate text-[11px] font-semibold text-[#64748b]">{company || "HaulDirect"}</p></div>
      {onSignOut && <button type="button" onClick={onSignOut} aria-label={w("Sign out","Cerrar sesión")} className="rounded-lg p-2 text-[#465365] hover:bg-[#edf1f5]"><LogOut className="size-4" /></button>}
    </div>
  </div>;
  return <>
    <aside className="sticky top-0 hidden h-dvh min-h-0 w-full self-start border-r border-[#dce3eb] bg-white lg:block" data-testid="shipper-style-sidebar">{renderNav(false)}</aside>
    <Sheet open={open} onOpenChange={setOpen}>
      <div className="flex min-h-12 items-center justify-between gap-2 border-b border-[#dce3eb] bg-white px-4 py-2 text-[#111827] lg:hidden">
        <SheetTrigger asChild><button type="button" className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-semibold hover:bg-[#edf1f5]" aria-expanded={open}><Menu className="size-5" />{w("Menu","Menú")}</button></SheetTrigger>
        <span className="text-sm font-extrabold">HaulDirect</span>
      </div>
      <SheetContent side="left" className="h-dvh w-[272px] max-w-[85vw] gap-0 border-[#dce3eb] bg-white p-0 text-[#111827] lg:hidden">
        <SheetTitle className="sr-only">{w("Workspace navigation","Navegación")}</SheetTitle>
        <SheetDescription className="sr-only">{w("HaulDirect operator menu","Menú de HaulDirect")}</SheetDescription>
        {renderNav(true)}
      </SheetContent>
    </Sheet>
  </>;
}

function DriverWorkspaceNav({ view, onView, lang, requests = 0 }: NavProps) {
  const w = (en: string, es: string) => workspaceLabel(lang,en,es);
  function item(tab: typeof driverTabs[number], mode: "sidebar"|"tablet"|"mobile") {
    const selected = view === tab.key, mobile = mode === "mobile";
    return <button key={tab.key} type="button" aria-current={selected ? "page" : undefined} aria-label={tab[lang]} onClick={() => onView?.(tab.key)} className={cn("relative flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-hd-gold",mode==="sidebar"?"w-full justify-start border-l-2 text-left":"justify-center",mobile&&"min-w-0 flex-1 flex-col gap-1 px-0.5 text-[10px] leading-tight",selected?"border-hd-gold bg-hd-gold/15 text-hd-gold-hi":"border-transparent text-[#C7CCD3] hover:bg-white/5")}><tab.icon className={cn("shrink-0",mobile?"size-[19px]":"size-5")}/><span className={cn(mobile&&"max-w-full break-words text-center")}>{tab[lang]}</span>{tab.key==="messages"&&requests>0&&<span className="rounded-full bg-hd-gold/20 px-1.5 text-hd-gold-hi">{requests}</span>}</button>;
  }
  return <>
    <nav aria-label={w("Workspace navigation","Navegación")} className="sticky top-4 mt-5 hidden self-start flex-col gap-1 rounded-2xl border border-hd-gold/25 bg-[#141A24] p-3 lg:flex">{driverTabs.map(tab=>item(tab,"sidebar"))}</nav>
    <nav aria-label={w("Workspace navigation","Navegación")} className="mt-5 hidden flex-wrap items-center gap-1 rounded-xl border border-hd-gold/25 bg-[#141A24] p-1.5 sm:flex lg:hidden">{driverTabs.map(tab=>item(tab,"tablet"))}</nav>
    <nav aria-label={w("Mobile navigation","Navegación móvil")} className="fixed inset-x-0 bottom-0 z-30 flex justify-around gap-0.5 border-t border-hd-gold/30 bg-[#10151F]/95 px-1 pt-2 pb-[max(.5rem,env(safe-area-inset-bottom))] backdrop-blur-xl sm:hidden">{driverTabs.map(tab=>item(tab,"mobile"))}</nav>
  </>;
}

function Tile({ icon: Icon, title, detail, onClick }: { icon: typeof Truck; title: string; detail: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="group flex min-h-[120px] flex-col items-start rounded-[20px] border border-hd-gold/35 bg-gradient-to-br from-[#1C2532] to-[#121720] p-4 text-left shadow-lg transition hover:border-hd-gold active:scale-[.98]"><Icon className="size-7 text-hd-gold-hi" /><span className="mt-auto flex w-full items-center justify-between gap-2 pt-3 font-semibold">{title}<ChevronRight className="size-4 shrink-0 text-[#C7CCD3]/70" /></span><span className="mt-1 text-xs leading-relaxed text-[#C7CCD3]">{detail}</span></button>;
}

export function WorkspaceHome({ data, lang, onView, onNew, onCard, onSignoff }: { data: FleetSnapshot; lang: Lang; onView: (v: WorkspaceView) => void; onNew: () => void; onCard: () => void; onSignoff: OpenEvidence }) {
  const w = (en: string, es: string) => workspaceLabel(lang,en,es);
  const owner = data.me.role === "owner";
  const active = data.loads.filter(l => l.status !== "delivered");
  const next = active.filter(l => l.status === "booked" || l.status === "en_route").sort((a,b) => a.pickupDate.localeCompare(b.pickupDate))[0];
  const company = data.profile?.companyName || "HaulDirect";
  return <section className="mt-5 grid gap-5 lg:grid-cols-[1.05fr_1fr]">
    <div>
      <div className="relative min-h-[225px] overflow-hidden rounded-[24px] border border-hd-gold/30 sm:min-h-[290px]">
        <img src="/images/hero-escalade-trailer.webp" alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#090C11] via-[#090C11]/45 to-transparent" />
        <div className="relative flex min-h-[225px] flex-col justify-end p-5 sm:min-h-[290px] sm:p-7">
          <p className="text-xs font-semibold uppercase tracking-[.22em] text-hd-gold-hi">{company}</p>
          <h1 className="mt-2 max-w-[360px] text-[32px] font-bold leading-tight tracking-tight sm:text-[38px]">{w("Your transport. Your business.", "Tu transporte. Tu negocio.")}</h1>
          <p className="mt-2 text-sm text-[#DFDFDF]">{data.profile?.driverName || (owner ? w("Carrier workspace","Espacio del transportista") : data.me.name)}</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {owner && <Tile icon={Truck} title={w("Create Shipment / Load","Crear envío / carga")} detail={w("Schedule pickup or delivery","Programar recogida o entrega")} onClick={onNew} />}
        <Tile icon={QrCode} title={w("My QR Card","Mi tarjeta QR")} detail={w("Share my carrier profile","Compartir perfil")} onClick={onCard} />
        <Tile icon={Layers} title={w("My Transports","Mis transportes")} detail={`${active.length} ${w("active","activos")} · ${data.loads.length-active.length} ${w("completed","completados")}`} onClick={() => onView("transports")} />
        {owner ? <Tile icon={MessageSquare} title={w("Messages","Mensajes")} detail={`${data.leads.length} ${w("pending customer requests","solicitudes pendientes")}`} onClick={() => onView("messages")} /> : <Tile icon={UserRound} title={w("Profile","Perfil")} detail={w("Your carrier details","Datos del transportista")} onClick={() => onView("profile")} />}
      </div>
    </div>
    <div className="flex flex-col gap-4">
      <button type="button" onClick={() => onView("dispatch")} className="flex min-h-24 items-center gap-4 rounded-[20px] border border-hd-gold/35 bg-gradient-to-br from-[#1C2532] to-[#121720] p-5 text-left"><Truck className="size-9 shrink-0 text-hd-gold-hi" /><span className="flex-1"><span className="block text-lg font-semibold">{w("Dispatch Dashboard","Panel de despacho")}</span><span className="mt-1 block text-sm text-[#C7CCD3]">{w(owner ? "Self-dispatch loads and manage your equipment" : "Manage assigned transports","Gestionar transportes y equipo")}</span></span><ChevronRight className="size-5 text-hd-gold-hi" /></button>
      <Card>
        <h2 className="flex items-center gap-2 font-semibold"><CalendarDays className="size-5 text-hd-gold-hi" />{w("Next Pickup","Próxima recogida")}</h2>
        <div className="mt-3 border-t border-hd-gold/15 pt-4">
          {next ? <><p className="text-lg font-bold">{vehicleLabel(next)}</p><p className="mt-1 text-sm text-[#C7CCD3]">{next.originCity}, {next.originState} → {next.destCity}, {next.destState}</p><p className="mt-1 text-sm text-hd-gold-hi">{next.pickupDate} {next.pickupStart}</p><button className={cn(action,"mt-4 w-full")} onClick={() => onSignoff(next.id, "pickup")} type="button"><FileSignature className="size-4" />{w("Pickup photos & signature","Fotos y firma de recogida")}</button></> : <><div className="flex items-center gap-4"><div className="flex-1"><p className="font-semibold">{w("No upcoming pickups","No hay recogidas próximas")}</p><p className="mt-1 text-sm text-[#C7CCD3]">{w(owner ? "Create a transport to schedule your next pickup." : "Assigned pickups will appear here.",owner ? "Crea un transporte para programar tu próxima recogida." : "Las recogidas asignadas aparecerán aquí.")}</p></div><img src="/images/escalade-featured.webp" alt="" className="h-20 w-28 rounded-xl object-cover" /></div>{owner && <GoldButton className="mt-4 h-12 text-[15px]" onClick={onNew}><Plus className="size-5" />{w("Create Shipment / Load","Crear envío / carga")}</GoldButton>}</>}
        </div>
      </Card>
      {owner && <button type="button" onClick={() => onView("directory")} className="flex items-center gap-3 rounded-[20px] border border-hd-gold/30 bg-[#141A24] p-4 text-left"><ContactRound className="size-7 text-hd-gold-hi" /><span className="flex-1"><span className="block font-semibold">{w("Customer Directory","Directorio de clientes")}</span><span className="block text-sm text-[#C7CCD3]">{w("Contacts and transport history","Contactos e historial")}</span></span><ChevronRight className="size-5 text-hd-gold-hi"/></button>}
      <div className="flex items-center gap-2 text-sm text-[#C7CCD3]"><CheckCircle2 className="size-4 text-[#34C759]" />{w("Connected to HaulDirect","Conectado a HaulDirect")}</div>
    </div>
  </section>;
}

export function WorkspaceTransports({ data, lang, draft, onNew, onDiscard, onSignoff, onInvoice, onView, initialFilter = "active", extra, completedExtra }: { data: FleetSnapshot; lang: Lang; draft: TransportDraft | null; onNew: () => void; onDiscard: () => void; onSignoff: OpenEvidence; onInvoice: (id: string) => void; onView: (v: WorkspaceView) => void; initialFilter?: "active" | "completed"; extra?: ReactNode; completedExtra?: ReactNode }) {
  const w = (en: string, es: string) => workspaceLabel(lang,en,es);
  const owner = data.me.role === "owner";
  const [filter, setFilter] = useState<"active"|"drafts"|"completed">(initialFilter);
  const active = data.loads.filter(l => l.status !== "delivered");
  const done = data.loads.filter(l => l.status === "delivered");
  const list = filter === "active" ? active : done;
  return <section className="mt-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-[30px] font-bold">{owner ? (filter === "completed" ? w("Delivered","Entregados") : filter === "drafts" ? w("Drafts","Borradores") : w("Active Loads","Cargas activas")) : w("Transports","Transportes")}</h1>{owner && <GoldButton className="h-11 w-auto text-sm" onClick={onNew}><Plus className="size-5" />{w("Create Shipment / Load","Crear envío / carga")}</GoldButton>}</div>
    <div className="mt-4 flex rounded-full border border-hd-gold/25 bg-[#141A24] p-1">
      {([{id:"active", label:w("Active","Activos"), count:active.length},...(owner ? [{id:"drafts",label:w("Drafts","Borradores"),count:draft ? 1 : 0}] : []),{id:"completed",label:w("Completed","Completados"),count:done.length}] as const).map(tab => <button key={tab.id} aria-pressed={filter === tab.id} className={cn("flex-1 rounded-full px-2 py-2.5 text-xs font-semibold sm:text-sm", filter === tab.id ? "bg-hd-gold/20 text-hd-gold-hi" : "text-[#C7CCD3]")} type="button" onClick={() => { if (owner && tab.id !== "drafts") onView(tab.id === "completed" ? "delivered" : "transports"); setFilter(tab.id as typeof filter); }}>{tab.label} ({tab.count})</button>)}
    </div>
    {filter === "active" && extra}
    {filter === "completed" && completedExtra}
    {filter === "drafts" ? <div className="mt-4">{draft ? <Card><p className="font-semibold">{[draft.values.year,draft.values.make,draft.values.model].filter(Boolean).join(" ") || w("Unsaved transport","Transporte sin enviar")}</p><p className="mt-1 text-sm text-[#C7CCD3]">{draft.values.originCity || "—"} → {draft.values.destCity || "—"}</p><p className="mt-1 text-xs text-[#C7CCD3]">{w("Draft in this browser tab","Borrador en esta pestaña")}</p><div className="mt-4 flex flex-wrap gap-2"><GoldButton className="h-11 w-auto text-sm" onClick={onNew}>{w("Resume draft","Continuar borrador")}</GoldButton><button type="button" className={action} onClick={onDiscard}>{w("Discard draft","Descartar borrador")}</button></div></Card> : <Card className="py-10 text-center"><Layers className="mx-auto size-10 text-hd-gold-hi" /><p className="mt-3 font-semibold">{w("No drafts","No hay borradores")}</p><p className="mt-1 text-sm text-[#C7CCD3]">{w("Your unfinished transport will appear here.","Tu transporte sin terminar aparecerá aquí.")}</p></Card>}</div> :
      list.length ? <div className="mt-4 grid gap-3 md:grid-cols-2">{list.map(load => <Card key={load.id}><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-mono text-hd-gold-hi">{load.reference}</p><h2 className="mt-1 text-lg font-bold">{vehicleLabel(load)}</h2></div><Badge tone={load.status === "delivered" ? "success" : "gold"}>{translate(lang,load.status)}</Badge></div><p className="mt-3 text-sm">{load.originCity}, {load.originState} → {load.destCity}, {load.destState}</p>{(load.originStreet || load.destStreet) && <p className="mt-1 text-xs text-[#C7CCD3]">{[load.originStreet,load.destStreet].filter(Boolean).join(" → ")}</p>}<p className="mt-1 text-sm text-[#C7CCD3]">{load.pickupDate} → {load.deliveryDate}</p><div className="mt-3"><EvidenceActions load={load} lang={lang} onOpen={onSignoff} /></div><div className="mt-4 flex flex-wrap gap-2">{owner && <button type="button" className={action} onClick={() => onInvoice(load.id)}>{w("Invoice","Factura")}</button>}<button type="button" className={action} onClick={() => onView("dispatch")}>{w("Dispatch","Despacho")}</button></div></Card>)}</div> : <Card className="mt-4 py-12 text-center"><Truck className="mx-auto size-12 text-hd-gold-hi" /><h2 className="mt-4 font-semibold">{filter === "completed" ? w("No completed transports","No hay transportes completados") : (owner ? w("No active self-dispatch loads","No hay cargas propias activas") : w("No active transports","No hay transportes activos"))}</h2><p className="mt-2 text-sm text-[#C7CCD3]">{w("Scheduled and in-transit vehicles appear here.","Los vehículos programados y en tránsito aparecen aquí.")}</p>{owner && filter === "active" && <GoldButton className="mx-auto mt-5 h-12 max-w-[230px] text-sm" onClick={onNew}><Plus className="size-5" />{w("Create Shipment / Load","Crear envío / carga")}</GoldButton>}</Card>}
  </section>;
}

export function WorkspaceDirectory({ data, lang, onInvoice }: { data: FleetSnapshot; lang: Lang; onInvoice: (id: string) => void }) {
  const w = (en: string, es: string) => workspaceLabel(lang,en,es);
  const [search,setSearch] = useState("");
  const contacts = directoryOf(data);
  const visible = contacts.filter(c => [c.name,c.email,c.phone].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="mt-6"><h1 className="text-[30px] font-bold">{w("Customer Directory","Directorio de clientes")}</h1><p className="mt-2 text-sm text-[#C7CCD3]">{w("Contacts from your actual transports and direct QR requests.","Contactos de tus transportes y solicitudes QR.")}</p><div className="relative mt-4"><Search className="absolute left-3 top-3.5 size-5 text-hd-gold-hi" /><TextInput aria-label={w("Search customers","Buscar clientes")} className="pl-10" value={search} placeholder={w("Name, email or phone","Nombre, correo o teléfono")} onChange={e => setSearch(e.target.value)}/></div><div className="mt-4 grid gap-3 md:grid-cols-2">
    {visible.map(c => <Card key={c.id}><p className="font-bold text-lg">{c.name || c.email || c.phone}</p><div className="mt-2 flex flex-wrap gap-3 text-sm text-hd-gold-hi">{c.phone && <a className="flex items-center gap-1.5" href={`tel:${c.phone.replace(/[^\d+]/g,"")}`}><Phone className="size-4"/>{c.phone}</a>}{c.email && <a className="flex items-center gap-1.5 break-all" href={`mailto:${encodeURIComponent(c.email)}`}><Mail className="size-4"/>{c.email}</a>}</div><p className="mt-3 text-sm text-[#C7CCD3]">{c.loads.length} {w("transports","transportes")} · {c.requests} {w("pending requests","solicitudes pendientes")}</p>{c.loads.map(l => <button type="button" key={l.id} className="mt-2 flex w-full items-center justify-between gap-3 rounded-xl bg-[#0F1A2B] p-3 text-left text-sm" onClick={() => onInvoice(l.id)}><span>{l.reference} · {vehicleLabel(l)}</span><ChevronRight className="size-4 shrink-0 text-hd-gold-hi"/></button>)}</Card>)}
    {!visible.length && <Card className="py-8 text-center md:col-span-2"><ContactRound className="mx-auto size-11 text-hd-gold-hi" /><p className="mt-3 font-semibold">{contacts.length ? w("No matching contacts","Sin coincidencias") : w("No customer contacts yet","Aún no hay contactos")}</p><p className="mt-2 text-sm text-[#C7CCD3]">{w("Add a shipper contact when creating a transport, or receive a direct QR request.","Agrega un contacto al crear un transporte o recibe una solicitud QR.")}</p></Card>}
  </div></section>;
}

export function WorkspaceProfile({ data, lang, email, onCard, onAddUnit, onEditUnit }: { data: FleetSnapshot; lang: Lang; email: string; onCard: () => void; onAddUnit?: (kind: FleetUnit["kind"]) => void; onEditUnit?: (unit:FleetUnit) => void }) {
  const w = (en: string, es: string) => workspaceLabel(lang,en,es);
  const p = data.profile;
  const fields = [[w("Company","Empresa"),p?.companyName],[w("Driver","Conductor"),p?.driverName],["USDOT",p?.usdot],["MC",p?.mc],[w("Insurance","Seguro"),p?.insurance],[w("Phone","Teléfono"),p?.phone]];
  return <section className="mt-6 max-w-2xl"><h1 className="text-[30px] font-bold">{w("Profile","Perfil")}</h1><Card className="mt-4"><div className="flex items-center gap-4"><div className="bg-gold grid size-14 shrink-0 place-items-center rounded-full text-xl font-black text-[#0A0C10]">HD</div><div><p className="text-xl font-bold">{p?.driverName || data.me.name}</p><p className="break-all text-sm text-[#C7CCD3]">{email}</p></div></div><button type="button" className="mt-5 flex w-full items-center gap-3 rounded-xl border border-hd-gold/30 p-4 text-left font-semibold" onClick={onCard}><QrCode className="size-6 text-hd-gold-hi"/><span className="flex-1">{w("My QR Card","Mi tarjeta QR")}</span><ChevronRight className="size-5 text-hd-gold-hi"/></button></Card><Card className="mt-4"><h2 className="font-semibold">{w("Carrier details","Datos del transportista")}</h2><dl className="mt-2 divide-y divide-hd-gold/15">{fields.map(([label,value]) => <div key={label} className="flex justify-between gap-3 py-3 text-sm"><dt className="text-[#C7CCD3]">{label}</dt><dd className="max-w-[62%] text-right">{value || "—"}</dd></div>)}</dl>{data.me.role === "owner" && <GoldButton className="mt-3 h-11 text-sm" onClick={onCard}>{w("Edit carrier card","Editar tarjeta")}</GoldButton>}</Card><Card className="mt-4"><h2 className="flex items-center gap-2 font-semibold"><Truck className="size-5 text-hd-gold-hi"/>{w("Equipment inventory","Inventario de equipo")}</h2><p className="mt-2 text-sm text-[#C7CCD3]">{data.units.filter(u=>u.kind==="truck").length} {w("trucks","camiones")} · {data.units.filter(u=>u.kind==="trailer").length} {w("trailers","remolques")}</p>
  {data.units.length===0 && <p className="mt-3 text-sm">{w("No equipment registered yet.","No hay equipo registrado.")}</p>}
  <ul className="mt-3 divide-y divide-hd-gold/15">{data.units.map(unit=><li key={unit.id} className="flex items-center justify-between gap-2 py-3"><div className="min-w-0"><p className="font-semibold">{unit.kind==="truck"?w("Truck","Camión"):w("Trailer","Remolque")} #{unit.unitNumber}</p><p className="break-words text-sm text-[#C7CCD3]">{unit.specs || [unit.details?.year,unit.details?.make,unit.details?.model].filter(Boolean).join(" ") || "—"}</p><p className="text-xs text-[#C7CCD3]">{unit.onLoad?w("On load","En carga"):unit.status==="maintenance"?w("Maintenance","Mantenimiento"):w("Available","Disponible")}</p></div>{onEditUnit && <button type="button" className={action} onClick={()=>onEditUnit(unit)}>{w("Edit","Editar")}</button>}</li>)}</ul>
  {onAddUnit && <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={action} onClick={()=>onAddUnit("truck")}><Plus className="size-4"/>{w("Add truck","Agregar camión")}</button><button type="button" className={action} onClick={()=>onAddUnit("trailer")}><Plus className="size-4"/>{w("Add trailer","Agregar remolque")}</button></div>}</Card><Card className="mt-4"><h2 className="font-semibold">{w("Data & Settings","Datos y ajustes")}</h2><div className="mt-3 flex items-center justify-between gap-3 text-sm"><span>{w("Cloud connection","Conexión a la nube")}</span><span className="flex items-center gap-1.5 text-[#34C759]"><CheckCircle2 className="size-4"/>{w("Connected","Conectado")}</span></div><div className="mt-3 flex items-center justify-between gap-3 text-sm"><span>{w("Transport records","Registros")}</span><span>{data.loads.length}</span></div></Card></section>;
}

export function WorkspaceMessages({ data, lang, children }: { data: FleetSnapshot; lang: Lang; children: ReactNode }) {
  const w = (en: string, es: string) => workspaceLabel(lang,en,es);
  return <section className="mt-6"><h1 className="text-[30px] font-bold">{w("Messages & Requests","Mensajes y solicitudes")}</h1><p className="mt-2 text-sm text-[#C7CCD3]">{w("Direct requests received from your QR card. Reply by phone or email.","Solicitudes de tu tarjeta QR. Responde por teléfono o correo.")}</p>{data.leads.length ? children : <Card className="mt-4 py-12 text-center"><MessageSquare className="mx-auto size-12 text-hd-gold-hi"/><p className="mt-4 font-semibold">{w("No pending direct requests","No hay solicitudes pendientes")}</p><p className="mt-2 text-sm text-[#C7CCD3]">{w("When someone uses your business card to request transport, it arrives here.","Las solicitudes de transporte de tu tarjeta aparecen aquí.")}</p></Card>}<Link to="/operator" className={cn(action,"mt-4")}>{w("Open booking request console","Abrir consola de solicitudes")}<ChevronRight className="size-4"/></Link></section>;
}
