import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { Loader2 } from "lucide-react";

import { DriverGate } from "@/components/hd/driver-shell";
import { InspectionFlow } from "@/components/hd/inspection";
import { operatorFetch } from "@/components/hd/operator-shell";
import { getPublicConfig } from "@/lib/config.functions";
import type { AssignedView, InspectionDraft } from "@/lib/haul";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/driver/inspect/$id")({
  loader: () => getPublicConfig(),
  validateSearch: (search: Record<string, unknown>): { phase: "pickup" | "delivery" } => ({
    phase: search.phase === "delivery" ? "delivery" : "pickup",
  }),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Inspection · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: InspectPage,
});

function InspectPage() {
  const config = Route.useLoaderData();
  const { id } = Route.useParams();
  const { phase } = Route.useSearch();
  return <DriverGate firebase={config.firebase}>{(session) => <Inspect user={session.user} id={id} phase={phase} />}</DriverGate>;
}

function Inspect({ user, id, phase }: { user: User; id: string; phase: "pickup" | "delivery" }) {
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ["driver-inspect", id, phase],
    queryFn: () => operatorFetch<{ job: AssignedView; draft: InspectionDraft | null }>(user, `/api/driver/board?id=${id}&phase=${phase}`),
  });
  return (
    <main className="mx-auto min-h-dvh w-full max-w-[430px] bg-[#0A0C10] px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))] text-[#F4F1EA]">
      {query.isPending ? (
        <Loader2 className="mt-16 size-6 animate-spin text-[#C9A24B]" />
      ) : !query.data ? (
        <p className="mt-10 text-[14px] text-[#F4F1EA]/60">{query.error instanceof Error ? query.error.message : "This inspection isn't available."}</p>
      ) : (
        <InspectionFlow
          user={user}
          requestId={id}
          phase={phase}
          vehicle={query.data.job.vehicle}
          initial={query.data.draft}
          vinHint={query.data.job.vin}
          onDone={() => void navigate({ to: "/driver/jobs/$id", params: { id } })}
        />
      )}
    </main>
  );
}
