import { Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { useQuery } from "@tanstack/react-query";

import { operatorFetch } from "@/components/hd/operator-shell";
import type { AssignedView, OfferView } from "@/lib/haul";
import { formatPickupDate } from "@/lib/transport-request";

export function useDriverBoard(user: User) {
  return useQuery({
    queryKey: ["driver-board", user.uid],
    queryFn: () => operatorFetch<{ offers: OfferView[]; assigned: AssignedView[] }>(user, "/api/driver/board"),
  });
}

export function LoadRow({ job, linked, extra }: { job: OfferView | AssignedView; linked?: boolean; extra?: string }) {
  const body = (
    <>
      <p className="font-mono text-[12px] tracking-wider text-[#E8C979]">{job.reference}</p>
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
  const className = "block rounded-[16px] border border-[#C9A24B]/25 bg-[#141A24] p-4 active:scale-[0.99]";
  if (!linked) return <div className={className}>{body}</div>;
  return (
    <Link to="/driver/jobs/$id" params={{ id: job.id }} className={className}>
      {body}
    </Link>
  );
}
