import { createFileRoute } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { Loader2 } from "lucide-react";

import { LoadRow, useDriverBoard } from "@/components/hd/driver-board";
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
  return <DriverGate firebase={config.firebase}>{(session) => <Schedule user={session.user} />}</DriverGate>;
}

function Schedule({ user }: { user: User }) {
  const board = useDriverBoard(user);
  const groups = new Map<string, NonNullable<typeof board.data>["assigned"]>();
  for (const job of board.data?.assigned ?? []) {
    const list = groups.get(job.pickupDate) ?? [];
    list.push(job);
    groups.set(job.pickupDate, list);
  }
  const dates = [...groups.keys()].sort();
  return (
    <DriverFrame active="schedule">
      <DriverMark />
      <h1 className="mt-6 text-[30px] font-bold">Schedule</h1>
      {board.isPending ? (
        <Loader2 className="mt-8 size-5 animate-spin text-[#C9A24B]" />
      ) : dates.length === 0 ? (
        <p className="mt-6 text-[14px] text-[#F4F1EA]/55">Nothing assigned yet.</p>
      ) : (
        <div className="mt-5 flex flex-col gap-5">
          {dates.map((date) => (
            <section key={date}>
              <h2 className="text-[13px] font-semibold tracking-wider text-[#E8C979]">{formatPickupDate(date)}</h2>
              <ul className="mt-2 flex flex-col gap-2">
                {groups.get(date)?.map((job) => (
                  <li key={job.id}>
                    <LoadRow job={job} linked extra={job.statusLabel} />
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
