import { createFileRoute, Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { CalendarDays, Camera, ClipboardList, Loader2, QrCode, Truck } from "lucide-react";
import { useState } from "react";

import { DriverFrame, DriverGate, DriverMark } from "@/components/hd/driver-shell";
import { DriverAssignmentRow, useDriverAssignments } from "@/components/hd/driver-board";
import { operatorFetch } from "@/components/hd/operator-shell";
import { getPublicConfig } from "@/lib/config.functions";
import { nextDriverPickup, visibleDriverAssignments } from "@/lib/driver-assignments";
import type { DriverAssignment } from "@/lib/driver-assignments";
import { seo } from "@/lib/seo";
import { formatPickupDate } from "@/lib/transport-request";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/driver/")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Driver Home · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: DriverHomePage,
});

function DriverHomePage() {
  const config = Route.useLoaderData();
  return <DriverGate firebase={config.firebase}>{(session) => <Home user={session.user} driverId={session.driver.id} name={session.driver.name} available={session.driver.available} />}</DriverGate>;
}

function Home({ user, driverId, name, available }: { user: User; driverId: string; name: string; available: boolean }) {
  const board = useDriverAssignments(user, driverId);
  const [on, setOn] = useState(available);
  const next = nextDriverPickup(board.rows);
  const active = visibleDriverAssignments(board.rows, false).length;
  const offers = board.offers;

  async function toggle() {
    const nextOn = !on;
    setOn(nextOn);
    try {
      await operatorFetch(user, "/api/driver/me", { method: "POST", body: JSON.stringify({ available: nextOn }) });
    } catch {
      setOn(!nextOn);
    }
  }

  return (
    <DriverFrame active="home" wide={<HomeWide next={next} offers={offers} active={active} incomplete={board.isPending || board.isError} />}>
      <DriverMark />
      <p className="mt-6 text-[12px] font-semibold tracking-[0.28em] text-hd-gold-hi">GOOD TO SEE YOU</p>
      <h1 className="mt-2 text-[32px] font-bold tracking-tight">{name}</h1>
      <p className="mt-1 break-all text-xs font-semibold text-hd-gold-hi">DRIVER · {user.email}</p>
      <Link to="/driver/sign-in" className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-full border border-hd-gold/40 text-[14px] font-semibold text-hd-gold-hi">
        <QrCode className="size-4" /> My QR Card
      </Link>
      <button type="button" onClick={() => void toggle()} className="mt-4 flex w-full items-center justify-between rounded-[16px] border border-hd-gold/30 bg-[#141A24] px-4 py-3">
        <span className="text-[15px] font-semibold">Available for transport</span>
        <span className={cn("h-7 w-12 rounded-full p-1 transition-colors", on ? "bg-[#34C759]" : "bg-[#1B222E]")}>
          <span className={cn("block size-5 rounded-full bg-[#F4F1EA] transition-transform", on && "translate-x-5")} />
        </span>
      </button>
      <Link to="/dashboard" className="mt-4 block rounded-[16px] border border-hd-gold/40 bg-[#141A24] px-4 py-3 text-[15px] font-semibold text-hd-gold-hi">
        Assigned Shipment Workspace →
      </Link>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Tile to="/driver/offers" icon={ClipboardList} label="Load Offers" detail={offers === undefined ? "Checking offers" : offers ? `${offers} waiting` : "None waiting"} />
        <Tile to="/driver/schedule" icon={CalendarDays} label="Schedule" detail="Your days" />
        <Tile to="/driver/transports" icon={Truck} label="My Transports" detail={board.isPending || board.isError ? "Check assigned loads" : `${active} active`} />
        <Tile to="/driver/scan" icon={Camera} label="Scan VIN" detail="Match a load" />
      </div>
      <div className="mt-5">
        <p className="text-[12px] font-semibold tracking-[0.22em] text-hd-gold-hi">NEXT PICKUP</p>
        {board.isError && <p role="alert" className="mt-3 text-sm text-red-300">Some assignments could not be loaded. <button type="button" className="underline" onClick={board.retry}>Retry</button></p>}
        {board.isPending && !next ? (
          <Loader2 className="mt-4 size-5 animate-spin text-hd-gold" />
        ) : next ? (
          <div className="mt-3">
            <DriverAssignmentRow row={next} />
          </div>
        ) : board.isError ? null : (
          <p className="mt-3 rounded-[16px] border border-dashed border-hd-gold/30 p-4 text-[14px] text-[#F4F1EA]/55">
            No pickup scheduled. Offers show up here when dispatch sends one.
          </p>
        )}
      </div>
    </DriverFrame>
  );
}

function Tile({
  to,
  icon: Icon,
  label,
  detail,
}: {
  to: "/driver/offers" | "/driver/schedule" | "/driver/transports" | "/driver/scan";
  icon: typeof Truck;
  label: string;
  detail: string;
}) {
  return (
    <Link to={to} className="rounded-[18px] border border-hd-gold/35 bg-[#141A24] p-4 active:scale-[0.98]">
      <Icon className="size-5 text-hd-gold-hi" />
      <p className="mt-3 text-[15px] font-semibold">{label}</p>
      <p className="text-[12px] text-[#F4F1EA]/45">{detail}</p>
    </Link>
  );
}

function HomeWide({ next, offers, active, incomplete }: { next: DriverAssignment | undefined; offers: number | undefined; active: number; incomplete: boolean }) {
  return (
    <div className="sticky top-8 overflow-hidden rounded-[28px] border border-hd-gold/25">
      <img src="/images/escalade-featured.webp" alt="" className="h-[280px] w-full object-cover" />
      <div className="bg-[#0F1A2B] p-6">
        <p className="text-[12px] font-semibold tracking-[0.22em] text-hd-gold-hi">TODAY</p>
        <p className="mt-2 text-[28px] font-bold">{active ? `${active} active transport${active===1?"":"s"}` : incomplete ? "Checking assignments" : "No active transports"}</p>
        <p className="mt-2 text-[14px] text-[#F4F1EA]/60">
          {next ? `Next pickup ${formatPickupDate(next.pickupDate, "short")} · ${next.vehicle}` : incomplete ? "Assignment data is not complete." : active ? "No pending pickups." : "Nothing assigned ahead."}
        </p>
        <p className="mt-2 text-xs text-[#F4F1EA]/60">{offers===undefined ? "Checking offers" : `${offers} offers waiting`}</p>
      </div>
    </div>
  );
}
