import { createFileRoute } from "@tanstack/react-router";

import { dispatchResponse } from "@/server/dispatch";
import { authorizeFleet, fleetFileKey, saveFleetFile, snapshot } from "@/server/fleet";
import { noStoreJson } from "@/server/operator-auth";
import { getFile } from "@/server/store";

// Private BOL / inspection photos and signatures. Both directions need a signed-in owner or the assigned driver.
export const Route = createFileRoute("/api/fleet/file")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const auth = await authorizeFleet(request);
          if (!auth.ok) return auth.response;
          const url = new URL(request.url);
          const key = await fleetFileKey(auth.account, auth.user, url.searchParams.get("id") ?? "", url.searchParams.get("key") ?? "");
          const file = key ? await getFile(key) : null;
          if (!file) return noStoreJson({ ok: false, error: "Not found." }, 404);
          return new Response(file.bytes, {
            headers: { "content-type": file.contentType, "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
          });
        } catch (error) {
          return dispatchResponse(error);
        }
      },
      POST: async ({ request }) => {
        try {
          const auth = await authorizeFleet(request);
          if (!auth.ok) return auth.response;
          const form = await request.formData();
          const file = form.get("file");
          if (!(file instanceof File)) return noStoreJson({ ok: false, error: "Choose a photo." }, 422);
          const phase = form.get("phase");
          const kind = form.get("kind");
          if ((phase !== "pickup" && phase !== "delivery") || (kind !== "photo" && kind !== "signature")) {
            return noStoreJson({ ok: false, error: "Choose a valid evidence phase and type." }, 422);
          }
          await saveFleetFile(auth.account, auth.user, {
            id: String(form.get("id") ?? ""),
            phase,
            kind,
            signerName: String(form.get("signerName") ?? ""),
            file,
          });
          return noStoreJson(await snapshot(auth.account, auth.user, new URL(request.url).origin));
        } catch (error) {
          return dispatchResponse(error);
        }
      },
    },
  },
});
