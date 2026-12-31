import { createFileRoute } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { DriverTracking } from "@/components/hd/tracking/center";
import { MessageCenter } from "@/components/hd/tracking/messages";

import { DriverAssignmentRow, useDriverAssignments } from "@/components/hd/driver-board";
import { visibleDriverAssignments } from "@/lib/driver-assignments";
import { DriverFrame, DriverGate, DriverMark } from "@/components/hd/driver-shell";
import { getPublicConfig } from "@/lib/config.functions";
import { seo } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/driver/transports")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "My Transports · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: TransportsPage,
});

function TransportsPage() {
  const config = Route.useLoaderData();
  return <DriverGate firebase={config.firebase}>{(session) => <Transports user={session.user} driverId={session.driver.id} />}</DriverGate>;
}

function Transports({ user, driverId }: { user: User; driverId: string }) {
  const board = useDriverAssignments(user, driverId);
  const [filter, setFilter] = useState<"active" | "done" | "tracking" | "messages">("active");
  const rows = visibleDriverAssignments(board.rows, filter === "done");
  return (
    <DriverFrame active="transports">
      <DriverMark />
      <h1 className="mt-6 text-[30px] font-bold">My transports</h1>
      <p className="mt-1 break-all text-xs font-semibold text-hd-gold-hi">DRIVER · {user.email}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {(["active", "done", "tracking", "messages"] as const).map((id) => (
          <button key={id} type="button" onClick={() => setFilter(id)} className={cn("rounded-full px-4 py-2 text-[13px] font-semibold", filter === id ? "bg-gold text-[#0A0C10]" : "border border-hd-gold/30")}>
            {id === "active" ? "Active" : id === "done" ? "Delivered" : id === "tracking" ? "GPS" : "Messages"}
          </button>
        ))}
      </div>
      <div className={filter === "tracking" ? "" : "hidden"}><DriverTracking user={user}/></div>
      {(filter==="active"||filter==="done")&&board.isError&&<p role="alert" className="mt-3 text-sm text-red-300">Some assignments could not be loaded. <button type="button" className="underline" onClick={board.retry}>Retry</button></p>}
      {filter === "tracking" ? null : filter === "messages" ? <MessageCenter user={user} expectedRole="driver"/> : board.isPending && rows.length===0 ? (
        <Loader2 className="mt-8 size-5 animate-spin text-hd-gold" />
      ) : rows.length === 0 && board.isError ? null : rows.length === 0 ? (
        <p className="mt-6 text-[14px] text-[#F4F1EA]/55">{filter === "done" ? "No delivered transports yet." : "No assigned transports."}</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-2">
          {rows.map((row) => (
            <li key={row.key}>
              <DriverAssignmentRow row={row} />
            </li>
          ))}
        </ul>
      )}
    </DriverFrame>
  );
}
