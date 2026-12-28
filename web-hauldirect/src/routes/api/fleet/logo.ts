import { createFileRoute } from "@tanstack/react-router";

import { saveLogo } from "@/server/billing";
import { dispatchResponse } from "@/server/dispatch";
import { authorizeFleet, snapshot } from "@/server/fleet";
import { noStoreJson } from "@/server/operator-auth";

export const Route = createFileRoute("/api/fleet/logo")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const auth = await authorizeFleet(request);
          if (!auth.ok) return auth.response;
          if (auth.user.role !== "owner") return noStoreJson({ ok: false, error: "Only the owner can do that." }, 403);
          const file = (await request.formData()).get("file");
          if (!(file instanceof File)) return noStoreJson({ ok: false, error: "Choose an image." }, 422);
          await saveLogo(auth.account, file);
          return noStoreJson(await snapshot(auth.account, auth.user, new URL(request.url).origin));
        } catch (error) {
          return dispatchResponse(error);
        }
      },
    },
  },
});
