import { createFileRoute, notFound } from "@tanstack/react-router";

import { Wordmark } from "@/components/hd/brand";
import { getTracking } from "@/lib/tracking.functions";
import { seo } from "@/lib/seo";
import { cn } from "@/lib/utils";

const STEPS = [
  { id: "confirmed", label: "Confirmed" },
  { id: "picked_up", label: "Picked Up" },
  { id: "in_transit", label: "In Transit" },
  { id: "delivered", label: "Delivered" },
];

export const Route = createFileRoute("/track/$token")({
  loader: async ({ params }) => {
    const result = await getTracking({ data: params.token });
    if (result.kind === "missing") throw notFound();
    return result;
  },
  head: (ctx) => {
    const data = ctx.loaderData;
    if (!data || data.kind !== "live") {
      return { meta: [{ title: "Tracking expired · HaulDirect" }, { name: "robots", content: "noindex" }] };
    }
    return {
      meta: [
        ...seo(ctx, {
          title: `${data.view.reference} · HaulDirect`,
          description: `${data.view.vehicle} is ${data.view.statusLabel}.`,
        }).meta,
        { name: "robots", content: "noindex" },
      ],
    };
  },
  component: TrackPage,
});

function TrackPage() {
  const data = Route.useLoaderData();
  const { token } = Route.useParams();
  if (data.kind === "expired") {
    return (
      <main className="grid min-h-dvh place-items-center bg-[#0A0C10] px-6 text-center text-[#F4F1EA]">
        <div>
          <Wordmark size="md" className="justify-center" />
          <h1 className="mt-6 text-[28px] font-bold">This tracking link has expired</h1>
          <p className="mt-2 text-[15px] text-[#F4F1EA]/60">Ask your HaulDirect operator for a new link. This page is not listed in search.</p>
        </div>
      </main>
    );
  }
  const view = data.view;
  const index = Math.max(0, STEPS.findIndex((step) => step.id === view.status));
  return (
    <main className="min-h-dvh bg-[#0A0C10] text-[#F4F1EA]">
      <div className="mx-auto w-full max-w-[640px] px-5 pb-16 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <Wordmark size="md" />
        <p className="mt-8 text-[12px] font-semibold tracking-[0.28em] text-[#E8C979]">YOUR TRANSPORT</p>
        <h1 className="mt-2 text-[34px] font-bold tracking-tight">{view.vehicle}</h1>
        <p className="mt-1 font-mono text-[14px] text-[#E8C979]">{view.reference}</p>
        <ol className="mt-6 grid grid-cols-4 gap-2">
          {STEPS.map((step, i) => (
            <li key={step.id} className="text-center">
              <span className={cn("mx-auto block h-1.5 rounded-full", i <= index ? "bg-gold" : "bg-[#1B222E]")} />
              <span className={cn("mt-2 block text-[11px] font-semibold", i <= index ? "text-[#E8C979]" : "text-[#F4F1EA]/35")}>{step.label}</span>
            </li>
          ))}
        </ol>
        <section className="mt-6 rounded-[18px] border border-[#C9A24B]/30 bg-[#141A24] p-5">
          <p className="text-[12px] font-semibold tracking-wider text-[#E8C979]">LATEST</p>
          <p className="mt-2 text-[18px] font-semibold">{view.latestUpdate || view.statusLabel}</p>
          {view.latestUpdateAt && <p className="mt-1 text-[13px] text-[#F4F1EA]/45">{new Date(view.latestUpdateAt).toLocaleString()}</p>}
        </section>
        <section className="mt-3 rounded-[18px] border border-[#C9A24B]/30 bg-[#141A24] p-5">
          <p className="text-[14px]">
            <span className="text-[#E8C979]">Pickup</span> {view.pickupPlace || "City pending"} · {view.pickupWindow}
          </p>
          <p className="mt-2 text-[14px]">
            <span className="text-[#E8C979]">Delivery</span> {view.deliveryPlace || "City pending"} · {view.deliveryWindow}
          </p>
        </section>
        {view.hasReport && (
          <a
            href={`/api/track/${encodeURIComponent(token)}?report=1&phase=${view.status === "delivered" ? "delivery" : "pickup"}`}
            className="bg-gold mt-5 flex h-14 items-center justify-center rounded-full text-[16px] font-semibold text-[#0A0C10]"
          >
            Open inspection report
          </a>
        )}
      </div>
    </main>
  );
}
