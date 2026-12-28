import { createFileRoute } from "@tanstack/react-router";
import { handleAppearance } from "@/server/appearance";

export const Route = createFileRoute("/api/fleet/appearance")({
  server: {
    handlers: {
      GET: ({ request }) => handleAppearance(request),
      POST: ({ request }) => handleAppearance(request),
    },
  },
});
