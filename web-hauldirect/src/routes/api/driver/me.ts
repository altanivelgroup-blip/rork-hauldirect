import { createFileRoute } from "@tanstack/react-router";

import { readJson } from "@/server/api-input";
import { dispatchResponse, setDriverAvailable } from "@/server/dispatch";
import { authorizeDriver } from "@/server/driver-auth";
import { serviceAccount } from "@/server/firebase";
import { noStoreJson } from "@/server/operator-auth";

export const Route = createFileRoute("/api/driver/me")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await authorizeDriver(request);
        if (!auth.ok) return auth.response;
        return noStoreJson({ ok: true, driver: auth.driver, email: auth.email });
      },
      POST: async ({ request }) => {
        const auth = await authorizeDriver(request);
        if (!auth.ok) return auth.response;
        const account = serviceAccount();
        if (!account) return noStoreJson({ ok: false, error: "Firestore isn't connected." }, 409);
        try {
          const body = await readJson(request);
          await setDriverAvailable(account, auth.driver.id, body.available === true);
          return noStoreJson({ ok: true, available: body.available === true });
        } catch (error) {
          return dispatchResponse(error);
        }
      },
    },
  },
});
