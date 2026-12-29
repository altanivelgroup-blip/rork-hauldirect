import { createFileRoute } from "@tanstack/react-router";
import { handleDriverPhase3 } from "@/server/driver-phase3";

export const Route = createFileRoute("/api/driver/phase3")({
  server: { handlers: { GET: ({ request }) => handleDriverPhase3(request) } },
});
