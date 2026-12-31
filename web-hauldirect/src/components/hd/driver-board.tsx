import { Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { useQuery } from "@tanstack/react-query";

import { operatorFetch } from "@/components/hd/operator-shell";
import type { AssignedView, OfferView } from "@/lib/haul";
import type { FleetSnapshot } from "@/lib/fleet";
import { driverAssignments } from "@/lib/driver-assignments";
import type { DriverAssignment } from "@/lib/driver-assignments";
import { formatPickupDate } from "@/lib/transport-request";

export function useDriverBoard(user: User) {
  return useQuery({
    queryKey: ["driver-board", user.uid],
    queryFn: () => operatorFetch<{ offers: OfferView[]; assigned: AssignedView[] }>(user, "/api/driver/board"),
    refetchInterval: 10_000,
  });
}

export function LoadRow({ job, linked, extra }: { job: OfferView | AssignedView; linked?: boolean; extra?: string }) {
  const body = (
    <>
      <p className="font-mono text-[12px] tracking-wider text-hd-gold-hi">{job.reference}</p>
      <p className="mt-1 text-[16px] font-semibold">{job.vehicle}</p>
      <p className="mt-1 text-[14px] text-[#F4F1EA]/65">
        {job.pickupPlace} → {job.deliveryPlace}
      </p>
      <p className="mt-1 text-[12px] text-[#F4F1EA]/45">
        {formatPickupDate(job.pickupDate, "short")} · {job.windowLabel} · {job.equipment} · {job.payLabel}
        {extra ? ` · ${extra}` : ""}
      </p>
    </>
  );
  const className = "block rounded-[16px] border border-hd-gold/25 bg-[#141A24] p-4 active:scale-[0.99]";
  if (!linked) return <div className={className}>{body}</div>;
  return (
    <Link to="/driver/jobs/$id" params={{ id: job.id }} className={className}>
      {body}
    </Link>
  );
}

// Both existing protected APIs remain the source of truth for their own records.
export function useDriverAssignments(user: User, driverId: string) {
  const board = useDriverBoard(user);
  const fleet = useQuery({
    queryKey: ["driver-fleet-assignments", user.uid, driverId],
    queryFn: async () => {
      const snapshot = await operatorFetch<FleetSnapshot>(user, "/api/fleet");
      if (snapshot.me.role !== "driver" || snapshot.me.driverId !== driverId) throw new Error("Driver identity changed. Sign in again.");
      return snapshot;
    },
    refetchInterval: 10_000,
    retry: 1,
  });
  return {
    rows: driverAssignments(board.data?.assigned ?? [], fleet.data, driverId),
    offers: board.data?.offers.length,
    isPending: board.isPending || fleet.isPending,
    isError: board.isError || fleet.isError,
    retry: () => { void board.refetch(); void fleet.refetch(); },
  };
}

export function DriverAssignmentRow({ row }: { row: DriverAssignment }) {
  if (row.source === "request") return <LoadRow job={row.job} linked extra={row.job.statusLabel} />;
  const job = row.job;
  return <Link to="/dashboard" search={{view:"transports"}} className="block rounded-[16px] border border-hd-gold/25 bg-[#141A24] p-4 active:scale-[0.99]">
    <p className="font-mono text-[12px] tracking-wider text-hd-gold-hi">{job.reference}</p>
    <p className="mt-1 text-[16px] font-semibold">{row.vehicle}</p>
    <p className="mt-1 text-[14px] text-[#F4F1EA]/65">{job.originCity}, {job.originState} → {job.destCity}, {job.destState}</p>
    <p className="mt-1 text-[12px] text-[#F4F1EA]/60">{formatPickupDate(job.pickupDate, "short")} · {job.pickupStart} · {job.status.replaceAll("_", " ")}</p>
    <p className="mt-2 text-xs font-semibold text-hd-gold-hi">Open assigned transports</p>
  </Link>;
}
