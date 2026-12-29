import {createFileRoute} from "@tanstack/react-router";
import {handleDriverPhase5} from "@/server/driver-phase5";
export const Route=createFileRoute("/api/driver/phase5")({
  server:{handlers:{GET:({request})=>handleDriverPhase5(request),POST:({request})=>handleDriverPhase5(request)}},
});
