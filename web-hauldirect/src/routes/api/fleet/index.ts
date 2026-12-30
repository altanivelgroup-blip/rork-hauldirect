import { createFileRoute } from "@tanstack/react-router";

import { readJson } from "@/server/api-input";
import { DispatchError, dispatchResponse } from "@/server/dispatch";
import { authorizeFleet, fleetAction, snapshot } from "@/server/fleet";
import { confirmQuickEvidence, createQuickEvidence, quickEvidenceSnapshot } from "@/server/quick-evidence";
import { noStoreJson } from "@/server/operator-auth";

// GET: the signed-in person's dashboard. POST: one action, then the fresh dashboard.
export const Route = createFileRoute("/api/fleet/")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const auth = await authorizeFleet(request);
          if (!auth.ok) return auth.response;
          if (new URL(request.url).searchParams.get("quickEvidence") === "1") return noStoreJson(await quickEvidenceSnapshot(auth.account, auth.user));
          return noStoreJson(await snapshot(auth.account, auth.user, new URL(request.url).origin));
        } catch (error) {
          return dispatchResponse(error);
        }
      },
      POST: async ({ request }) => {
        try {
          const auth = await authorizeFleet(request);
          if (!auth.ok) return auth.response;
          const origin = new URL(request.url).origin;
          const body = await readJson(request);
          if (new URL(request.url).searchParams.get("quickEvidence") === "1") {
            if (body.action === "confirm") return noStoreJson(await confirmQuickEvidence(auth.account, auth.user, body));
            return noStoreJson(await createQuickEvidence(auth.account, auth.user, body), 201);
          }
          if (body.action === "createLoad") console.info("HaulDirect shipment submission received");
          await fleetAction(auth.account, auth.user, body, origin);
          try {
            return noStoreJson(await snapshot(auth.account, auth.user, origin));
          } catch (error) {
            if (body.action === "createLoad") throw new DispatchError("Shipment saved to Firestore, but the dashboard could not refresh. Return to Active Loads; do not submit again.", "shipment_saved_refresh_failed",503);
            throw error;
          }
        } catch (error) {
          const response = dispatchResponse(error);
          // Record the class of a rejected write without logging request bodies,
          // identity tokens, addresses or customer/evidence identifiers.
          console.warn("HaulDirect fleet write rejected", {status:response.status,code:error instanceof DispatchError?error.code:"unexpected"});
          return response;
        }
      },
    },
  },
});
