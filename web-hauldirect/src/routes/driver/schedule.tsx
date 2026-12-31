import { createFileRoute } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { Loader2 } from "lucide-react";

import { DriverAssignmentRow, useDriverAssignments } from "@/components/hd/driver-board";
import type { DriverAssignment } from "@/lib/driver-assignments";
import { DriverFrame, DriverGate, DriverMark } from "@/components/hd/driver-shell";
import { getPublicConfig } from "@/lib/config.functions";
import { seo } from "@/lib/seo";
import { formatPickupDate } from "@/lib/transport-request";

export const Route = createFileRoute("/driver/schedule")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Driver Schedule · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: SchedulePage,
});

function SchedulePage() {
  const config = Route.useLoaderData();
  return <DriverGate firebase={config.firebase}>{(session) => <Schedule user={session.user} driverId={session.driver.id} />}</DriverGate>;
}

function Schedule({ user, driverId }: { user: User; driverId: string }) {
  const board = useDriverAssignments(user, driverId);
  const groups = new Map<string, DriverAssignment[]>();
  for (const job of board.rows) {
    const list = groups.get(job.pickupDate) ?? [];
    list.push(job);
    groups.set(job.pickupDate, list);
  }
  const dates = [...groups.keys()].sort();
  return (
    <DriverFrame active="schedule">
      <DriverMark />
      <h1 className="mt-6 text-[30px] font-bold">Schedule</h1>
      {board.isError&&<p role="alert" className="mt-3 text-sm text-red-300">Some assignments could not be loaded. <button type="button" className="underline" onClick={board.retry}>Retry</button></p>}
      {board.isPending && dates.length===0 ? (
        <Loader2 className="mt-8 size-5 animate-spin text-hd-gold" />
      ) : dates.length === 0 && board.isError ? null : dates.length === 0 ? (
        <p className="mt-6 text-[14px] text-[#F4F1EA]/55">Nothing assigned yet.</p>
      ) : (
        <div className="mt-5 flex flex-col gap-5">
          {dates.map((date) => (
            <section key={date}>
              <h2 className="text-[13px] font-semibold tracking-wider text-hd-gold-hi">{formatPickupDate(date)}</h2>
              <ul className="mt-2 flex flex-col gap-2">
                {groups.get(date)?.map((job) => (
                  <li key={job.key}>
                    <DriverAssignmentRow row={job} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </DriverFrame>
  );
}
