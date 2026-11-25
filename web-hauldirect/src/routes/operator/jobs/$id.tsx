import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { ArrowLeft, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Badge, GoldButton } from "@/components/hd/brand";
import { QrMark } from "@/components/hd/qr-mark";
import { Field, TextInput } from "@/components/hd/fields";
import { OperatorBar, OperatorGate } from "@/components/hd/operator-chrome";
import { operatorFetch } from "@/components/hd/operator-shell";
import { getPublicConfig } from "@/lib/config.functions";
import type { DriverProfile } from "@/lib/haul";
import { seo } from "@/lib/seo";
import { formatPhone, formatPickupDate } from "@/lib/transport-request";

type Job = {
  id: string;
  reference: string;
  vehicle: string;
  status: string;
  jobStatus: string;
  statusLabel: string;
  pickupPlace: string;
  deliveryPlace: string;
  pickupStreet: string;
  deliveryStreet: string;
  pickupZip: string;
  deliveryZip: string;
  pickupDate: string;
  windowLabel: string;
  vin: string;
  equipment: string;
  payCents: number;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  notes: string;
  driver: string;
  assignedDriverId: string;
  offerStatus: string;
  latestUpdate: string;
  shareInspection: boolean;
  trackingUrl: string;
  trackingExpiresAt: string;
};

export const Route = createFileRoute("/operator/jobs/$id")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Dispatch · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: JobPage,
});

function JobPage() {
  const config = Route.useLoaderData();
  const { id } = Route.useParams();
  return (
    <OperatorGate firebase={config.firebase}>
      {(session) => <JobDesk user={session.user} email={session.email} auth={session.auth} id={id} />}
    </OperatorGate>
  );
}

function JobDesk({ user, email, auth, id }: { user: User; email: string; auth: import("firebase/auth").Auth; id: string }) {
  const query = useQuery({
    queryKey: ["operator-job", id],
    queryFn: () => operatorFetch<{ job: Job }>(user, `/api/operator/jobs?id=${id}`),
  });
  const drivers = useQuery({
    queryKey: ["operator-drivers"],
    queryFn: () => operatorFetch<{ drivers: DriverProfile[] }>(user, "/api/operator/drivers"),
  });
  const job = query.data?.job;
  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6 lg:px-8">
      <OperatorBar email={email} active="schedule" onSignOut={() => void import("firebase/auth").then(({ signOut }) => signOut(auth))} />
      <Link to="/operator/schedule" className="mt-4 inline-flex items-center gap-1 text-[13px] font-semibold text-[#E8C979]">
        <ArrowLeft className="size-4" /> Schedule
      </Link>
      {query.isPending ? (
        <Loader2 className="mt-10 size-6 animate-spin text-[#C9A24B]" />
      ) : !job ? (
        <p className="mt-8 text-[#E5484D]">{query.error instanceof Error ? query.error.message : "That transport isn't available."}</p>
      ) : (
        <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
          <section className="rounded-[18px] border border-[#C9A24B]/30 bg-[#141A24] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[13px] tracking-wider text-[#E8C979]">{job.reference}</p>
                <h1 className="mt-1 text-[28px] font-bold tracking-tight">{job.vehicle}</h1>
              </div>
              <Badge tone={job.jobStatus === "delivered" ? "success" : job.jobStatus === "cancelled" ? "danger" : "gold"}>
                {job.statusLabel}
              </Badge>
            </div>
            <ol className="mt-5 flex flex-col gap-3 border-l border-[#C9A24B]/30 pl-4">
              <li>
                <p className="text-[12px] font-semibold tracking-wider text-[#E8C979]">PICKUP</p>
                <p className="font-semibold">{job.pickupStreet || job.pickupPlace || job.pickupZip}</p>
                <p className="text-[13px] text-[#F4F1EA]/55">
                  {job.pickupPlace} {job.pickupZip} · {formatPickupDate(job.pickupDate)} · {job.windowLabel}
                </p>
              </li>
              <li>
                <p className="text-[12px] font-semibold tracking-wider text-[#E8C979]">DELIVERY</p>
                <p className="font-semibold">{job.deliveryStreet || job.deliveryPlace || job.deliveryZip}</p>
                <p className="text-[13px] text-[#F4F1EA]/55">
                  {job.deliveryPlace} {job.deliveryZip}
                </p>
              </li>
            </ol>
            <div className="mt-5 grid gap-2 text-[14px] text-[#F4F1EA]/75 sm:grid-cols-2">
              <p>{job.contactName}</p>
              {job.contactPhone && <a href={`tel:${job.contactPhone}`} className="text-[#E8C979]">{formatPhone(job.contactPhone)}</a>}
              {job.contactEmail && <p className="truncate">{job.contactEmail}</p>}
              {job.vin && <p className="font-mono text-[13px]">{job.vin}</p>}
              <p className="capitalize">{job.equipment || "Open"} trailer</p>
              <p>{job.driver || "No driver assigned"}</p>
            </div>
            {job.latestUpdate && <p className="mt-4 text-[13px] text-[#F4F1EA]/50">Latest: {job.latestUpdate}</p>}
            {job.notes && <p className="mt-2 text-[14px] text-[#F4F1EA]/65">{job.notes}</p>}
            {job.trackingUrl && (
              <div className="mt-5">
                <QrMark value={job.trackingUrl} label="CUSTOMER TRACKING" />
                <p className="mt-2 break-all text-[12px] text-[#F4F1EA]/45">{job.trackingUrl}</p>
              </div>
            )}
          </section>
          <DispatchPanel user={user} job={job} drivers={drivers.data?.drivers ?? []} onChange={() => void query.refetch()} />
        </div>
      )}
    </div>
  );
}

function DispatchPanel({
  user,
  job,
  drivers,
  onChange,
}: {
  user: User;
  job: Job;
  drivers: DriverProfile[];
  onChange: () => void;
}) {
  const [driverId, setDriverId] = useState("");
  const [pay, setPay] = useState(job.payCents ? String(job.payCents / 100) : "");
  const [date, setDate] = useState(job.pickupDate);
  const [busy, setBusy] = useState("");
  const [armCancel, setArmCancel] = useState(false);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action);
    try {
      await operatorFetch(user, "/api/operator/jobs", { method: "POST", body: JSON.stringify({ action, id: job.id, ...extra }) });
      toast.success("Saved");
      onChange();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update this transport");
    } finally {
      setBusy("");
      setArmCancel(false);
    }
  }

  async function openReport(phase: "pickup" | "delivery") {
    const token = await user.getIdToken();
    const res = await fetch(`/api/operator/jobs?id=${job.id}&phase=${phase}&report=1`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      toast.error(body.error ?? "That inspection isn't signed yet.");
      return;
    }
    const url = URL.createObjectURL(await res.blob());
    window.open(url, "_blank");
  }

  const closed = job.jobStatus === "cancelled" || job.jobStatus === "delivered" || job.status !== "confirmed";
  return (
    <section className="flex flex-col gap-4 rounded-[18px] border border-[#C9A24B]/30 bg-[#0F1A2B] p-5 lg:sticky lg:top-4 lg:self-start">
      <h2 className="text-[18px] font-semibold">Dispatch</h2>
      {!closed && (
        <>
          <Field id="offerDriver" label="Offer to a driver">
            <select
              id="offerDriver"
              value={driverId}
              onChange={(e) => setDriverId(e.target.value)}
              className="h-12 w-full rounded-[14px] border border-[#C9A24B]/25 bg-[#1B222E] px-3 text-[16px]"
            >
              <option value="">Choose a driver</option>
              {drivers.filter((driver) => driver.active).map((driver) => (
                <option key={driver.id} value={driver.id}>
                  {driver.name}
                </option>
              ))}
            </select>
          </Field>
          <Field id="pay" label="Pay" hint="Shown on the offer. Street address stays hidden until they accept.">
            <TextInput id="pay" inputMode="decimal" value={pay} onChange={(e) => setPay(e.target.value)} placeholder="450" />
          </Field>
          <GoldButton
            type="button"
            loading={busy === "offer"}
            disabled={!driverId}
            onClick={() => void act("offer", { driverId, payCents: Math.round(Number(pay || 0) * 100) })}
          >
            Send offer
          </GoldButton>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={!!busy} onClick={() => void act("assign-owner")} className="h-12 rounded-full border border-[#C9A24B]/40 text-[14px] font-semibold text-[#E8C979]">
              Assign to me
            </button>
            <button type="button" disabled={!!busy} onClick={() => void act("unassign")} className="h-12 rounded-full border border-[#C9A24B]/40 text-[14px] font-semibold text-[#E8C979]">
              Unassign
            </button>
          </div>
          <Field id="reschedule" label="Move pickup">
            <TextInput id="reschedule" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="[color-scheme:dark]" />
          </Field>
          <button type="button" disabled={!!busy || date === job.pickupDate} onClick={() => void act("reschedule", { pickupDate: date })} className="h-12 rounded-full border border-[#C9A24B]/40 text-[14px] font-semibold text-[#E8C979] disabled:opacity-40">
            Reschedule
          </button>
        </>
      )}
      <button type="button" disabled={!!busy} onClick={() => void act("tracking", { revoke: Boolean(job.trackingUrl) })} className="h-12 rounded-full border border-[#C9A24B]/40 text-[14px] font-semibold text-[#E8C979]">
        {job.trackingUrl ? "Revoke and replace tracking link" : "Create tracking link"}
      </button>
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void act("share", { share: !job.shareInspection })}
        className="h-12 rounded-full border border-[#C9A24B]/40 text-[14px] font-semibold text-[#E8C979]"
      >
        {job.shareInspection ? "Stop sharing inspection" : "Share signed inspection"}
      </button>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => void openReport("pickup")} className="h-11 rounded-full bg-[#141A24] text-[13px] font-semibold text-[#E8C979]">
          Pickup PDF
        </button>
        <button type="button" onClick={() => void openReport("delivery")} className="h-11 rounded-full bg-[#141A24] text-[13px] font-semibold text-[#E8C979]">
          Delivery PDF
        </button>
      </div>
      {job.status === "confirmed" && job.jobStatus !== "cancelled" && job.jobStatus !== "delivered" && (
        <button
          type="button"
          onClick={() => (armCancel ? void act("cancel") : setArmCancel(true))}
          className="h-12 rounded-full border border-[#E5484D]/50 text-[14px] font-semibold text-[#E5484D]"
        >
          {armCancel ? "Tap again to cancel" : "Cancel transport"}
        </button>
      )}
    </section>
  );
}

