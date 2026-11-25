import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { GoldButton } from "@/components/hd/brand";
import { useDriverBoard } from "@/components/hd/driver-board";
import { DriverFrame, DriverGate, DriverMark } from "@/components/hd/driver-shell";
import { VinScan } from "@/components/hd/vin-scan";
import { getPublicConfig } from "@/lib/config.functions";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/driver/scan")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Scan VIN · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: ScanPage,
});

function ScanPage() {
  const config = Route.useLoaderData();
  return <DriverGate firebase={config.firebase}>{(session) => <Scan user={session.user} />}</DriverGate>;
}

function Scan({ user }: { user: import("firebase/auth").User }) {
  const board = useDriverBoard(user);
  const navigate = useNavigate();
  const [miss, setMiss] = useState<{ vin: string; label: string } | null>(null);

  return (
    <DriverFrame active="home">
      <DriverMark />
      <h1 className="mt-5 text-[28px] font-bold">Scan VIN</h1>
      <p className="mt-1 text-[14px] text-[#F4F1EA]/55">Matches a transport already assigned to you. Nothing is invented from the scan.</p>
      <div className="mt-4">
        <VinScan
          onUse={(vin, decoded) => {
            const match = board.data?.assigned.find((job) => job.vin.toUpperCase() === vin);
            if (match) {
              void navigate({ to: "/driver/jobs/$id", params: { id: match.id } });
              return;
            }
            setMiss({
              vin,
              label: decoded ? `${decoded.year} ${decoded.make} ${decoded.model}` : "No NHTSA match",
            });
          }}
        />
      </div>
      {miss && (
        <div className="mt-4 rounded-[16px] border border-[#C9A24B]/30 bg-[#141A24] p-4">
          <p className="font-mono text-[14px] text-[#E8C979]">{miss.vin}</p>
          <p className="mt-1 text-[14px]">{miss.label}</p>
          <p className="mt-2 text-[13px] text-[#F4F1EA]/55">This VIN isn't on a transport assigned to you.</p>
          <GoldButton className="mt-4" type="button" onClick={() => setMiss(null)}>
            Scan again
          </GoldButton>
        </div>
      )}
    </DriverFrame>
  );
}
