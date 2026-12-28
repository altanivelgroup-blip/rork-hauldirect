import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { FileSignature, Loader2, LogOut, Plus, QrCode, ReceiptText, Truck } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { AppearanceButton } from "@/components/hd/appearance";
import { Badge, Card, GoldButton, Wordmark } from "@/components/hd/brand";
import { SelectInput } from "@/components/hd/fields";
import { CardPanel, InvoiceBadge, InvoicePanel } from "@/components/hd/fleet/billing";
import { Drawer, DriverOptions, LoadForm, SignoffSection, UnitForm, driverName, translator } from "@/components/hd/fleet/forms";
import type { Act, T } from "@/components/hd/fleet/forms";
import { operatorFetch } from "@/components/hd/operator-shell";
import { money, ratePerMileCents } from "@/lib/fleet";
import type { FleetLoad, FleetSnapshot, FleetUnit } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";
import { cn } from "@/lib/utils";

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

export function FleetDashboard({ user, lang, onLang, onSignOut }: { user: User; lang: Lang; onLang: (l: Lang) => void; onSignOut: () => void }) {
  const t = translator(lang);
  const client = useQueryClient();
  const key = ["fleet", user.uid];
  const query = useQuery({ queryKey: key, queryFn: () => operatorFetch<FleetSnapshot>(user, "/api/fleet"), refetchInterval: 10_000, retry: 1 });
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [form, setForm] = useState<"load" | "truck" | "trailer" | null>(null);
  const [signoffId, setSignoffId] = useState("");
  const [fleetWanted, setFleetWanted] = useState(false);
  const [truckFilter, setTruckFilter] = useState("");
  const [driverFilter, setDriverFilter] = useState("");
  const [invoiceLoadId, setInvoiceLoadId] = useState("");
  const [cardOpen, setCardOpen] = useState(false);
  const [leadId, setLeadId] = useState("");

  const apply = (next: FleetSnapshot) => {
    void client.cancelQueries({ queryKey: key });
    client.setQueryData(key, next);
  };
  const act: Act = async (body) => {
    setError("");
    setBusyId(typeof body.id === "string" ? body.id : "");
    try {
      apply(await operatorFetch<FleetSnapshot>(user, "/api/fleet", { method: "POST", body: JSON.stringify(body) }));
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : t("retry"));
      void client.invalidateQueries({ queryKey: key });
      return false;
    } finally {
      setBusyId("");
    }
  };

  const data = query.data;
  const owner = data?.me.role === "owner";
  const trucks = data?.units.filter((u) => u.kind === "truck") ?? [];
  const fleet = trucks.length >= 2 || (fleetWanted && trucks.length >= 1);
  const single = !fleet;
  const loads = (data?.loads ?? []).filter(
    (l) => (!fleet || !truckFilter || l.truckId === truckFilter) && (!fleet || !driverFilter || l.driverId === driverFilter),
  );
  const active = loads.filter((l) => l.status !== "delivered");
  const done = loads.filter((l) => l.status === "delivered").reverse();
  const signing = data?.loads.find((l) => l.id === signoffId);
  const billing = data?.loads.find((l) => l.id === invoiceLoadId);
  const closeForm = () => {
    setForm(null);
    setLeadId("");
  };
  const addTruck = () => {
    setFleetWanted(trucks.length >= 1);
    setForm("truck");
  };

  return (
    <div className="mx-auto max-w-[1180px] px-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/" aria-label="HaulDirect home">
          <Wordmark size="sm" />
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {data && (
            <Link to={owner ? "/operator" : "/driver"} className={small}>
              {t(owner ? "requests" : "driverHome")}
            </Link>
          )}
          <button type="button" className={small} onClick={() => setCardOpen(true)} disabled={!data}>
            <QrCode className="size-4" /> {t("myCard")}
          </button>
          <AppearanceButton lang={lang} />
          <LanguageToggle lang={lang} onChange={onLang} />
          <button type="button" onClick={onSignOut} aria-label={t("signOut")} className={small}>
            <LogOut className="size-4" />
          </button>
        </div>
      </header>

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
        <main>
          <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[12px] font-semibold tracking-[0.24em] text-hd-gold-hi">{t("selfDispatch")}</p>
              <h1 className="mt-1 text-[32px] font-bold tracking-tight">{t(!owner ? "myLoads" : fleet ? "fleetDispatch" : "myRig")}</h1>
              {owner && fleet && trucks.length < 2 && (
                <button type="button" onClick={() => setFleetWanted(false)} className="text-[13px] font-semibold text-[#C7CCD3]/70 underline">
                  {t("backToRig")}
                </button>
              )}
            </div>
            {owner && trucks.length > 0 && (
              <GoldButton onClick={() => setForm("load")} className="sm:w-auto">
                <Plus className="size-5" /> {t("createLoad")}
              </GoldButton>
            )}
          </div>

          {error && (
            <p role="alert" className="mt-4 rounded-[14px] border border-[#E5484D]/50 bg-[#E5484D]/10 px-4 py-3 text-[14px]">
              {error}
            </p>
          )}

          {data.kpis && (
            <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Kpi label={t("activeLoads")} value={String(data.kpis.activeLoads)} />
              <Kpi label={t("availableTrucks")} value={String(data.kpis.availableTrucks)} />
              <Kpi label={t("gross30")} value={money(data.kpis.gross30Cents)} />
              <Kpi label={t("avgRpm")} value={data.kpis.avgRatePerMileCents ? money(data.kpis.avgRatePerMileCents, 2) : "—"} />
            </div>
          )}

          {owner && trucks.length === 0 && (
            <Card className="mt-5 text-center">
              <Truck className="mx-auto size-8 text-hd-gold" />
              <h2 className="mt-2 text-[20px] font-bold">{t("setupTitle")}</h2>
              <p className="mt-1 text-[14px] text-[#F4F1EA]/60">{t("setupBody")}</p>
              <GoldButton onClick={() => setForm("truck")} className="mt-4 sm:w-auto">
                <Plus className="size-5" /> {t("addTruck")}
              </GoldButton>
            </Card>
          )}

          {owner && single && trucks[0] && (
            <Card className="mt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[17px] font-semibold">{t("myEquipment")}</h2>
                <div className="flex gap-2">
                  <button type="button" className={small} onClick={() => setForm("trailer")}>
                    <Plus className="size-4" /> {t("trailer")}
                  </button>
                  <button type="button" className={small} onClick={addTruck}>
                    <Plus className="size-4" /> {t("addTruck")}
                  </button>
                </div>
              </div>
              <ul className="mt-3 divide-y divide-hd-gold/15">
                {data.units.map((u) => (
                  <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div>
                      <p className="font-semibold">
                        {t(u.kind)} #{u.unitNumber}
                      </p>
                      <p className="text-[13px] text-[#F4F1EA]/55">{u.specs || "—"}</p>
                    </div>
                    <UnitStatus unit={u} t={t} act={act} busy={busyId === u.id} />
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {owner && fleet && (
            <div className="mt-5 grid grid-cols-2 gap-3 sm:max-w-md">
              <SelectInput aria-label={t("truck")} value={truckFilter} onChange={(e) => setTruckFilter(e.target.value)}>
                <option value="">{t("allTrucks")}</option>
                {trucks.map((u) => (
                  <option key={u.id} value={u.id}>
                    #{u.unitNumber}
                  </option>
                ))}
              </SelectInput>
              <SelectInput aria-label={t("driver")} value={driverFilter} onChange={(e) => setDriverFilter(e.target.value)}>
                <option value="">{t("allDrivers")}</option>
                <DriverOptions snapshot={data} t={t} />
              </SelectInput>
            </div>
          )}

          {data.leads.length > 0 && (
            <section className="mt-6" aria-label={t("directLead")}>
              <ul className="grid gap-3 md:grid-cols-2">
                {data.leads.map((lead) => (
                  <li key={lead.id}>
                    <Card className="h-full border-hd-gold">
                      <Badge tone="gold">
                        {t("directLead")} · {t("pending")}
                      </Badge>
                      <p className="mt-2 text-[17px] font-semibold">
                        {lead.pickup} → {lead.delivery}
                      </p>
                      <p className="text-[14px]">{lead.cargo}</p>
                      <p className="mt-1 text-[13px] text-[#F4F1EA]/60">
                        {[lead.contactName, lead.phone, lead.email].filter(Boolean).join(" · ")}
                      </p>
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          className="bg-gold h-9 rounded-full px-4 text-[13px] font-semibold text-[#0A0C10]"
                          onClick={() => {
                            setLeadId(lead.id);
                            setForm(trucks.length ? "load" : "truck");
                          }}
                        >
                          {t("book")}
                        </button>
                        <button type="button" className={small} onClick={() => void act({ action: "dismissLead", id: lead.id })}>
                          {t("dismiss")}
                        </button>
                      </div>
                    </Card>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <LoadTable title={t("board")} loads={active} snapshot={data} fleet={fleet} t={t} act={act} busyId={busyId} onSignoff={setSignoffId} onInvoice={setInvoiceLoadId} />
          {done.length > 0 && (
            <LoadTable title={t("delivered_list")} loads={done} snapshot={data} fleet={fleet} t={t} act={act} busyId={busyId} onSignoff={setSignoffId} onInvoice={setInvoiceLoadId} />
          )}

          {owner && fleet && (
            <Card className="mt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[17px] font-semibold">{t("roster")}</h2>
                <button type="button" className={small} onClick={() => setForm("truck")}>
                  <Plus className="size-4" /> {t("addUnit")}
                </button>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-[14px]">
                  <thead className="text-[12px] uppercase tracking-wider text-[#F4F1EA]/45">
                    <tr>
                      <th className="py-2">{t("unit")}</th>
                      <th>{t("equipment")}</th>
                      <th>{t("specs")}</th>
                      <th>{t("status")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hd-gold/15">
                    {data.units.map((u) => (
                      <tr key={u.id}>
                        <td className="py-3 font-semibold tabular-nums">#{u.unitNumber}</td>
                        <td>{t(u.kind)}</td>
                        <td className="text-[#F4F1EA]/60">{u.specs || "—"}</td>
                        <td>
                          <UnitStatus unit={u} t={t} act={act} busy={busyId === u.id} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <Drawer open={form !== null} title={form === "load" ? t("newLoad") : t("addUnit")} onClose={closeForm}>
            {error && <p role="alert" className="mb-3 text-[14px] font-medium text-[#E5484D]">{error}</p>}
            {form === "load" && <LoadForm key={leadId} lead={data.leads.find((l) => l.id === leadId)} snapshot={data} trucks={trucks} single={single} t={t} act={act} onDone={closeForm} />}
            {(form === "truck" || form === "trailer") && <UnitForm key={form} snapshot={data} kind={form} t={t} act={act} onDone={() => setForm(null)} />}
          </Drawer>
          <Drawer open={Boolean(billing)} title={t("invoice")} onClose={() => setInvoiceLoadId("")}>
            {error && <p role="alert" className="mb-3 text-[14px] font-medium text-[#E5484D]">{error}</p>}
            {billing && <InvoicePanel key={billing.id} load={billing} data={data} t={t} lang={lang} act={act} />}
          </Drawer>
          <Drawer open={cardOpen} title={t("myCard")} onClose={() => setCardOpen(false)}>
            {error && <p role="alert" className="mb-3 text-[14px] font-medium text-[#E5484D]">{error}</p>}
            {cardOpen && <CardPanel data={data} user={user} t={t} lang={lang} act={act} onSnapshot={apply} />}
          </Drawer>
          <Drawer open={Boolean(signing)} title={t("bol")} onClose={() => setSignoffId("")}>
            {signing && (
              <div className="flex flex-col gap-4">
                <p className="text-[14px] text-[#F4F1EA]/60">
                  {signing.reference} · {signing.originCity}, {signing.originState} → {signing.destCity}, {signing.destState}
                </p>
                <SignoffSection key={`${signing.id}-p`} user={user} load={signing} phase="pickup" t={t} onSnapshot={apply} />
                <SignoffSection key={`${signing.id}-d`} user={user} load={signing} phase="delivery" t={t} onSnapshot={apply} />
              </div>
            )}
          </Drawer>
        </main>
      )}
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <Card className="p-4">
      <p className="text-[12px] font-semibold text-[#F4F1EA]/55">{label}</p>
      <p className="mt-1 text-[26px] font-bold tabular-nums tracking-tight">{value}</p>
    </Card>
  );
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
}: {
  title: string;
  loads: FleetLoad[];
  snapshot: FleetSnapshot;
  fleet: boolean;
  t: T;
  act: Act;
  busyId: string;
  onSignoff: (id: string) => void;
  onInvoice: (id: string) => void;
}) {
  const owner = snapshot.me.role === "owner";
  const trucks = snapshot.units.filter((u) => u.kind === "truck");
  const unitNumber = (id: string) => snapshot.units.find((u) => u.id === id)?.unitNumber ?? "—";
  const cell = "py-3 pr-4 align-top";
  const head: ReactNode[] = [t("route"), t("cargo"), t("truck"), ...(owner ? [t("rate")] : []), t("status"), ""];
  return (
    <Card className="mt-6">
      <h2 className="text-[17px] font-semibold">{title}</h2>
      {loads.length === 0 ? (
        <p className="mt-3 text-[14px] text-[#F4F1EA]/55">{t("noLoads")}</p>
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
                  </td>
                  <td className={cell}>
                    <p>{[load.year, load.make, load.model].filter(Boolean).join(" ") || load.commodity || "—"}</p>
                    <p className="font-mono text-[12px] text-[#F4F1EA]/55">{load.vin || t(load.equipment)}</p>
                  </td>
                  <td className={cell}>
                    {owner && fleet && load.status !== "delivered" ? (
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
                    )}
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
                    <div className="flex flex-col items-stretch gap-1.5">
                      {load.status !== "delivered" && (
                        <button
                          type="button"
                          disabled={busyId === load.id}
                          onClick={() => void act({ action: "advance", id: load.id, from: load.status })}
                          className="bg-gold h-9 rounded-full px-3.5 text-[13px] font-semibold text-[#0A0C10] active:scale-95 disabled:opacity-50"
                        >
                          {t(`next_${load.status}`)}
                        </button>
                      )}
                      <button type="button" className={small} onClick={() => onSignoff(load.id)}>
                        <FileSignature className="size-4" /> {t("bol")}
                      </button>
                      {owner && (
                        <button type="button" className={small} onClick={() => onInvoice(load.id)}>
                          <ReceiptText className="size-4" /> {t("invoice")}
                        </button>
                      )}
                    </div>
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
