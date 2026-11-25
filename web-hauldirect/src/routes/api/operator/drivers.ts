import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";

import { readJson } from "@/server/api-input";
import { createDriver, dispatchResponse, listDrivers, setDriverActive } from "@/server/dispatch";
import { serviceAccount } from "@/server/firebase";
import { authorizeOperator, noStoreJson } from "@/server/operator-auth";

export const Route = createFileRoute("/api/operator/drivers")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await authorizeOperator(request);
        if (!auth.ok) return auth.response;
        const account = serviceAccount();
        if (!account) return noStoreJson({ ok: true, drivers: [] });
        try {
          return noStoreJson({ ok: true, drivers: await listDrivers(account) });
        } catch (error) {
          return dispatchResponse(error);
        }
      },
      POST: async ({ request }) => {
        const auth = await authorizeOperator(request);
        if (!auth.ok) return auth.response;
        const account = serviceAccount();
        if (!account) return noStoreJson({ ok: false, error: "Firestore isn't connected." }, 409);
        try {
          const body = await readJson(request);
          if (body.action === "active") {
            const id = typeof body.id === "string" ? body.id : "";
            if (!/^[A-Za-z0-9]{8,40}$/.test(id)) return noStoreJson({ ok: false, error: "Choose a driver." }, 422);
            await setDriverActive(account, id, body.active === true);
            return noStoreJson({ ok: true });
          }
          const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
          const password = typeof body.password === "string" ? body.password : "";
          const name = typeof body.name === "string" ? body.name.trim() : "";
          if (name.length < 2) return noStoreJson({ ok: false, error: "Enter the driver's name." }, 422);
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return noStoreJson({ ok: false, error: "Enter a valid email." }, 422);
          if (password.length < 8) return noStoreJson({ ok: false, error: "The initial password needs at least 8 characters." }, 422);
          const apiKey = typeof env.FIREBASE_WEB_API_KEY === "string" ? env.FIREBASE_WEB_API_KEY : "";
          const created = await createDriver(account, apiKey, {
            name,
            email,
            phone: typeof body.phone === "string" ? body.phone : "",
            carrier: typeof body.carrier === "string" ? body.carrier : "",
            truck: typeof body.truck === "string" ? body.truck : "",
            trailer: typeof body.trailer === "string" ? body.trailer : "",
            password,
          });
          return noStoreJson({ ok: true, ...created });
        } catch (error) {
          return dispatchResponse(error);
        }
      },
    },
  },
});
