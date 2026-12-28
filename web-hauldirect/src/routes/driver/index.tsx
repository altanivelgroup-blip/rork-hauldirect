import { createFileRoute, Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { CalendarDays, Camera, ClipboardList, Loader2, QrCode, Truck } from "lucide-react";
import { useState } from "react";

import { DriverFrame, DriverGate, DriverMark } from "@/components/hd/driver-shell";
import { LoadRow, useDriverBoard } from "@/components/hd/driver-board";
import { operatorFetch } from "@/components/hd/operator-shell";
import { getPublicConfig } from "@/lib/config.functions";
import type { AssignedView } from "@/lib/haul";
import { seo } from "@/lib/seo";
import { formatPickupDate, isoDate } from "@/lib/transport-request";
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
  return <DriverGate firebase={config.firebase}>{(session) => <Home user={session.user} name={session.driver.name} available={session.driver.available} />}</DriverGate>;
}

function Home({ user, name, available }: { user: User; name: string; available: boolean }) {
  const board = useDriverBoard(user);
  const [on, setOn] = useState(available);
  const today = isoDate(new Date());
  const next = (board.data?.assigned ?? [])
    .filter((job) => job.jobStatus !== "delivered" && job.pickupDate >= today)
    .sort((a, b) => a.pickupDate.localeCompare(b.pickupDate))[0];
  const offers = board.data?.offers.length ?? 0;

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
    <DriverFrame active="home" wide={<HomeWide next={next} offers={offers} />}>
      <DriverMark />
      <p className="mt-6 text-[12px] font-semibold tracking-[0.28em] text-[#E8C979]">GOOD TO SEE YOU</p>
      <h1 className="mt-2 text-[32px] font-bold tracking-tight">{name.split(" ")[0]}</h1>
      <Link to="/driver/sign-in" className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-full border border-[#C9A24B]/40 text-[14px] font-semibold text-[#E8C979]">
        <QrCode className="size-4" /> My QR Card
      </Link>
      <button type="button" onClick={() => void toggle()} className="mt-4 flex w-full items-center justify-between rounded-[16px] border border-[#C9A24B]/30 bg-[#141A24] px-4 py-3">
        <span className="text-[15px] font-semibold">Available for transport</span>
        <span className={cn("h-7 w-12 rounded-full p-1 transition-colors", on ? "bg-[#34C759]" : "bg-[#1B222E]")}>
          <span className={cn("block size-5 rounded-full bg-[#F4F1EA] transition-transform", on && "translate-x-5")} />
        </span>
      </button>
      <Link to="/dashboard" className="mt-4 block rounded-[16px] border border-[#C9A24B]/40 bg-[#141A24] px-4 py-3 text-[15px] font-semibold text-[#E8C979]">
        Dispatch Dashboard →
      </Link>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Tile to="/driver/offers" icon={ClipboardList} label="Load Offers" detail={offers ? `${offers} waiting` : "None waiting"} />
        <Tile to="/driver/schedule" icon={CalendarDays} label="Schedule" detail="Your days" />
        <Tile to="/driver/transports" icon={Truck} label="My Transports" detail="Assigned loads" />
        <Tile to="/driver/scan" icon={Camera} label="Scan VIN" detail="Match a load" />
      </div>
      <div className="mt-5">
        <p className="text-[12px] font-semibold tracking-[0.22em] text-[#E8C979]">NEXT PICKUP</p>
        {board.isPending ? (
          <Loader2 className="mt-4 size-5 animate-spin text-[#C9A24B]" />
        ) : next ? (
          <div className="mt-3">
            <LoadRow job={next} linked extra={next.statusLabel} />
          </div>
        ) : (
          <p className="mt-3 rounded-[16px] border border-dashed border-[#C9A24B]/30 p-4 text-[14px] text-[#F4F1EA]/55">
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
    <Link to={to} className="rounded-[18px] border border-[#C9A24B]/35 bg-[#141A24] p-4 active:scale-[0.98]">
      <Icon className="size-5 text-[#E8C979]" />
      <p className="mt-3 text-[15px] font-semibold">{label}</p>
      <p className="text-[12px] text-[#F4F1EA]/45">{detail}</p>
    </Link>
  );
}

function HomeWide({ next, offers }: { next: AssignedView | undefined; offers: number }) {
  return (
    <div className="sticky top-8 overflow-hidden rounded-[28px] border border-[#C9A24B]/25">
      <img src="/images/escalade-featured.webp" alt="" className="h-[280px] w-full object-cover" />
      <div className="bg-[#0F1A2B] p-6">
        <p className="text-[12px] font-semibold tracking-[0.22em] text-[#E8C979]">TODAY</p>
        <p className="mt-2 text-[28px] font-bold">{offers ? `${offers} offer${offers === 1 ? "" : "s"} waiting` : "No offers waiting"}</p>
        <p className="mt-2 text-[14px] text-[#F4F1EA]/60">
          {next ? `Next pickup ${formatPickupDate(next.pickupDate, "short")} · ${next.vehicle}` : "Nothing assigned ahead."}
        </p>
      </div>
    </div>
  );
}
