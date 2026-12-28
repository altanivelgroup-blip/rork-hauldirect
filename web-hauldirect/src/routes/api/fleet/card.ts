import { createFileRoute } from "@tanstack/react-router";
import { getCardWallet } from "@/server/card-wallet";

export const Route = createFileRoute("/api/fleet/card")({
  server: { handlers: { GET: ({ request }) => getCardWallet(request) } },
});
