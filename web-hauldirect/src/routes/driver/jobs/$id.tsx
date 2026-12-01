import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { ArrowLeft, Loader2, MapPin, Phone } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Badge, GoldButton } from "@/components/hd/brand";
import { useDriverBoard } from "@/components/hd/driver-board";
import { DriverFrame, DriverGate, DriverMark } from "@/components/hd/driver-shell";
import { QrMark } from "@/components/hd/qr-mark";
import { operatorFetch } from "@/components/hd/operator-shell";
import { getPublicConfig } from "@/lib/config.functions";
import type { AssignedView } from "@/lib/haul";
import { seo } from "@/lib/seo";
import { formatPhone, formatPickupDate } from "@/lib/transport-request";

export const Route = createFileRoute("/driver/jobs/$id")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Transport · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: JobPage,
});

function JobPage() {
  const config = Route.useLoaderData();
  const { id } = Route.useParams();
  return <DriverGate firebase={config.firebase}>{(session) => <Detail user={session.user} id={id} />}</DriverGate>;
}

function Detail({ user, id }: { user: User; id: string }) {
  const board = useDriverBoard(user);
  const job = board.data?.assigned.find((item) => item.id === id);
  const client = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  async function markTransit() {
    setBusy(true);
    try {
      await operatorFetch(user, "/api/driver/board", {
        method: "POST",
        body: JSON.stringify({ action: "status", id, status: "in_transit" }),
      });
      await client.invalidateQueries({ queryKey: ["driver-board"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update status");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DriverFrame active="transports">
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Back" onClick={() => void navigate({ to: "/driver/transports" })} className="grid size-10 place-items-center rounded-full border border-[#C9A24B]/30">
          <ArrowLeft className="size-4" />
        </button>
        <DriverMark />
      </div>
      {board.isPending ? (
        <Loader2 className="mt-10 size-6 animate-spin text-[#C9A24B]" />
      ) : !job ? (
        <p className="mt-8 text-[14px] text-[#F4F1EA]/60">This transport isn't assigned to you.</p>
      ) : (
        <JobBody job={job} busy={busy} onTransit={() => void markTransit()} user={user} />
      )}
    </DriverFrame>
  );
}

function JobBody({ job, busy, onTransit, user }: { job: AssignedView; busy: boolean; onTransit: () => void; user: User }) {
  const next = job.jobStatus === "confirmed" ? "pickup" : job.jobStatus === "in_transit" ? "delivery" : "";
  return (
    <div className="mt-4">
      <div className="overflow-hidden rounded-[18px] border border-[#C9A24B]/30">
        <img src="/images/escalade-featured.webp" alt="" className="h-36 w-full object-cover" />
        <div className="bg-[#141A24] p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-mono text-[12px] text-[#E8C979]">{job.reference}</p>
              <h1 className="mt-1 text-[22px] font-bold">{job.vehicle}</h1>
            </div>
            <Badge tone={job.jobStatus === "delivered" ? "success" : "gold"}>{job.statusLabel}</Badge>
          </div>
        </div>
      </div>
      <ol className="mt-4 flex flex-col gap-3 rounded-[16px] bg-[#141A24] p-4">
        <Stop label="Pickup" street={job.pickupStreet} place={job.pickupPlace} zip={job.pickupZip} when={`${formatPickupDate(job.pickupDate, "short")} · ${job.windowLabel}`} />
        <Stop label="Delivery" street={job.deliveryStreet} place={job.deliveryPlace} zip={job.deliveryZip} when={job.deliveryWindowLabel} />
      </ol>
      <div className="mt-3 rounded-[16px] bg-[#141A24] p-4">
        <p className="font-semibold">{job.contactName}</p>
        {job.contactPhone && (
          <a href={`tel:${job.contactPhone}`} className="mt-2 flex items-center gap-2 text-[15px] font-semibold text-[#E8C979]">
            <Phone className="size-4" /> {formatPhone(job.contactPhone)}
          </a>
        )}
        {job.vin && <p className="mt-2 font-mono text-[13px] text-[#F4F1EA]/55">{job.vin}</p>}
        {job.latestUpdate && <p className="mt-2 text-[13px] text-[#F4F1EA]/45">{job.latestUpdate}</p>}
      </div>
      {job.trackingUrl ? (
        <div className="mt-3">
          <QrMark value={job.trackingUrl} label="CUSTOMER TRACKING" />
        </div>
      ) : (
        <p className="mt-3 text-[13px] text-[#F4F1EA]/45">No tracking link yet. Dispatch creates it.</p>
      )}
      <div className="mt-4 flex flex-col gap-2">
        {next && (
          <Link to="/driver/inspect/$id" params={{ id: job.id }} search={{ phase: next }}>
            <GoldButton type="button">{next === "pickup" ? "Start pickup inspection" : "Start delivery inspection"}</GoldButton>
          </Link>
        )}
        {job.jobStatus === "picked_up" && (
          <GoldButton type="button" loading={busy} onClick={onTransit}>
            Mark in transit
          </GoldButton>
        )}
        <ReportButtons user={user} id={job.id} />
      </div>
    </div>
  );
}

function Stop({ label, street, place, zip, when }: { label: string; street: string; place: string; zip: string; when: string }) {
  return (
    <li className="flex gap-3">
      <MapPin className="mt-0.5 size-4 shrink-0 text-[#E8C979]" />
      <div>
        <p className="text-[11px] font-semibold tracking-wider text-[#E8C979]">{label.toUpperCase()}</p>
        {street || place || zip ? (
          <>
            <p className="font-semibold">{street || "Address not provided"}</p>
            <p className="text-[13px] text-[#F4F1EA]/55">
              {place} {zip} · {when}
            </p>
          </>
        ) : (
          <p className="font-semibold">Address not provided</p>
        )}
        {!(street || place || zip) && <p className="mt-0.5 text-[13px] text-[#F4F1EA]/55">{when}</p>}
      </div>
    </li>
  );
}

function ReportButtons({ user, id }: { user: User; id: string }) {
  async function open(phase: "pickup" | "delivery") {
    const token = await user.getIdToken();
    const res = await fetch(`/api/driver/board?id=${id}&phase=${phase}&report=1`, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) {
      toast.error("That inspection isn't signed yet.");
      return;
    }
    window.open(URL.createObjectURL(await res.blob()), "_blank");
  }
  return (
    <div className="grid grid-cols-2 gap-2">
      <button type="button" onClick={() => void open("pickup")} className="h-11 rounded-full border border-[#C9A24B]/30 text-[13px] font-semibold text-[#E8C979]">
        Pickup PDF
      </button>
      <button type="button" onClick={() => void open("delivery")} className="h-11 rounded-full border border-[#C9A24B]/30 text-[13px] font-semibold text-[#E8C979]">
        Delivery PDF
      </button>
    </div>
  );
}
