import { createFileRoute, useNavigate } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { GoldButton } from "@/components/hd/brand";
import { LoadRow, useDriverBoard } from "@/components/hd/driver-board";
import { DriverFrame, DriverGate, DriverMark } from "@/components/hd/driver-shell";
import { operatorFetch } from "@/components/hd/operator-shell";
import { getPublicConfig } from "@/lib/config.functions";
import type { OfferView } from "@/lib/haul";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/driver/offers")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Load Offers · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: OffersPage,
});

function OffersPage() {
  const config = Route.useLoaderData();
  return <DriverGate firebase={config.firebase}>{(session) => <Offers user={session.user} />}</DriverGate>;
}

function Offers({ user }: { user: User }) {
  const board = useDriverBoard(user);
  return (
    <DriverFrame active="offers">
      <DriverMark />
      <h1 className="mt-6 text-[30px] font-bold">Load offers</h1>
      <p className="mt-1 text-[14px] text-[#F4F1EA]/55">Street address, name, and phone appear only after you accept.</p>
      {board.isPending ? (
        <Loader2 className="mt-8 size-5 animate-spin text-[#C9A24B]" />
      ) : (board.data?.offers.length ?? 0) === 0 ? (
        <p className="mt-6 rounded-[16px] border border-dashed border-[#C9A24B]/30 p-4 text-[14px] text-[#F4F1EA]/55">
          No offers right now.
        </p>
      ) : (
        <ul className="mt-5 flex flex-col gap-4">
          {board.data?.offers.map((offer) => (
            <li key={offer.id}>
              <OfferCard user={user} offer={offer} />
            </li>
          ))}
        </ul>
      )}
    </DriverFrame>
  );
}

function OfferCard({ user, offer }: { user: User; offer: OfferView }) {
  const [busy, setBusy] = useState("");
  const client = useQueryClient();
  const navigate = useNavigate();
  async function decide(accept: boolean) {
    setBusy(accept ? "accept" : "decline");
    try {
      await operatorFetch(user, "/api/driver/board", {
        method: "POST",
        body: JSON.stringify({ action: "offer", id: offer.id, decision: accept ? "accept" : "decline" }),
      });
      if (accept) {
        // Refresh the board first so the job page finds the load under assigned transports.
        await client.invalidateQueries({ queryKey: ["driver-board"] });
        toast.success("Load accepted");
        await navigate({ to: "/driver/jobs/$id", params: { id: offer.id } });
      } else {
        toast.success("Offer declined");
        await client.invalidateQueries({ queryKey: ["driver-board"] });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That offer changed.");
    } finally {
      setBusy("");
    }
  }
  return (
    <div>
      <LoadRow job={offer} />
      <div className="mt-2 grid grid-cols-[0.8fr_1.2fr] gap-2">
        <button type="button" disabled={!!busy} onClick={() => void decide(false)} className="h-12 rounded-full border border-[#E5484D]/50 text-[14px] font-semibold text-[#E5484D]">
          {busy === "decline" ? "…" : "Decline"}
        </button>
        <GoldButton type="button" loading={busy === "accept"} onClick={() => void decide(true)}>
          Accept
        </GoldButton>
      </div>
    </div>
  );
}
