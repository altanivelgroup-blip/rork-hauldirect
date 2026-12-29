import { createFileRoute } from "@tanstack/react-router";
import { handleDriverPhase4 } from "@/server/driver-phase4";
export const Route=createFileRoute("/api/driver/phase4")({
  server:{handlers:{GET:({request})=>handleDriverPhase4(request),POST:({request})=>handleDriverPhase4(request)}},
});
