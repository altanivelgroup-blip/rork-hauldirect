import { createFileRoute } from "@tanstack/react-router";
import { handleMaintenance } from "@/server/maintenance";

export const Route = createFileRoute("/api/fleet/maintenance")({
  server: {
    handlers: {
      GET: ({ request }) => handleMaintenance(request),
      POST: ({ request }) => handleMaintenance(request),
    },
  },
});
