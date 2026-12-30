import { createFileRoute } from "@tanstack/react-router";

import { publicConfig } from "@/server/firebase";

// GET /api/config — public: whether submissions are live or demo-only, and the Firebase web config
// (public by design) the operator sign-in uses. Read at runtime, so connecting Firebase needs no rebuild.
export const Route = createFileRoute("/api/config")({
  server: {
    handlers: {
      GET: () => Response.json({ ...publicConfig(), fieldApiVersion: 1 }, { headers: { "cache-control": "no-store" } }),
    },
  },
});
