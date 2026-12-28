import { createFileRoute } from "@tanstack/react-router";

import { readJson } from "@/server/api-input";
import { dispatchResponse } from "@/server/dispatch";
import { authorizeFleet, fleetAction, snapshot } from "@/server/fleet";
import { noStoreJson } from "@/server/operator-auth";

// GET: the signed-in person's dashboard. POST: one action, then the fresh dashboard.
export const Route = createFileRoute("/api/fleet/")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const auth = await authorizeFleet(request);
          if (!auth.ok) return auth.response;
          return noStoreJson(await snapshot(auth.account, auth.user));
        } catch (error) {
          return dispatchResponse(error);
        }
      },
      POST: async ({ request }) => {
        try {
          const auth = await authorizeFleet(request);
          if (!auth.ok) return auth.response;
          await fleetAction(auth.account, auth.user, await readJson(request));
          return noStoreJson(await snapshot(auth.account, auth.user));
        } catch (error) {
          return dispatchResponse(error);
        }
      },
    },
  },
});
