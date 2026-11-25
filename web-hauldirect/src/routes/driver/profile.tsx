import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { DriverFrame, DriverGate, DriverMark } from "@/components/hd/driver-shell";
import { operatorFetch } from "@/components/hd/operator-shell";
import { getPublicConfig } from "@/lib/config.functions";
import { seo } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/driver/profile")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Driver Profile · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: ProfilePage,
});

function ProfilePage() {
  const config = Route.useLoaderData();
  return (
    <DriverGate firebase={config.firebase}>
      {(session) => {
        const driver = session.driver;
        return (
          <DriverFrame active="profile">
            <DriverMark />
            <h1 className="mt-6 text-[30px] font-bold">{driver.name}</h1>
            <p className="mt-1 text-[14px] text-[#F4F1EA]/55">{driver.email}</p>
            <dl className="mt-5 divide-y divide-[#C9A24B]/15 rounded-[16px] bg-[#141A24] px-4">
              {[
                ["Phone", driver.phone || "Not set"],
                ["Carrier", driver.carrier || "Not set"],
                ["Truck", driver.truck || "Not set"],
                ["Trailer", driver.trailer || "Not set"],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between py-3 text-[14px]">
                  <dt className="text-[#F4F1EA]/50">{label}</dt>
                  <dd className="font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            <Available user={session.user} initial={driver.available} />
            <button
              type="button"
              onClick={() => void import("firebase/auth").then(({ signOut }) => signOut(session.auth))}
              className="mt-6 h-12 w-full rounded-full border border-[#C9A24B]/40 text-[15px] font-semibold text-[#E8C979]"
            >
              Sign out
            </button>
          </DriverFrame>
        );
      }}
    </DriverGate>
  );
}

function Available({ user, initial }: { user: import("firebase/auth").User; initial: boolean }) {
  const [on, setOn] = useState(initial);
  return (
    <button
      type="button"
      onClick={() => {
        const next = !on;
        setOn(next);
        void operatorFetch(user, "/api/driver/me", { method: "POST", body: JSON.stringify({ available: next }) }).catch(() => setOn(!next));
      }}
      className="mt-4 flex w-full items-center justify-between rounded-[16px] border border-[#C9A24B]/30 bg-[#141A24] px-4 py-3"
    >
      <span className="text-[15px] font-semibold">Available</span>
      <span className={cn("h-7 w-12 rounded-full p-1", on ? "bg-[#34C759]" : "bg-[#1B222E]")}>
        <span className={cn("block size-5 rounded-full bg-[#F4F1EA] transition-transform", on && "translate-x-5")} />
      </span>
    </button>
  );
}
