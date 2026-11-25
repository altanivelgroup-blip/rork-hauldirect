import { createFileRoute } from "@tanstack/react-router";

import { authorizeOperator, noStoreJson } from "@/server/operator-auth";

// GET /api/operator/me — the sign-in page asks this right after Firebase sign-in, so only accounts the server
// accepts as operators are taken to the dashboard.
export const Route = createFileRoute("/api/operator/me")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await authorizeOperator(request);
        if (!auth.ok) return auth.response;
        return noStoreJson({ ok: true, email: auth.operator.email });
      },
    },
  },
});
