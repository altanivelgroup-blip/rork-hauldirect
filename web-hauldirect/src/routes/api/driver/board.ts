import { createFileRoute } from "@tanstack/react-router";

import { readJson } from "@/server/api-input";
import { advanceJob, decideOffer, dispatchResponse, driverBoard, getJob, readInspection } from "@/server/dispatch";
import { authorizeDriver } from "@/server/driver-auth";
import { signedInspectionPdf } from "@/server/inspection-pdf";
import { serviceAccount } from "@/server/firebase";
import { noStoreJson } from "@/server/operator-auth";
import { str } from "@/server/store";

export const Route = createFileRoute("/api/driver/board")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await authorizeDriver(request);
        if (!auth.ok) return auth.response;
        const account = serviceAccount();
        if (!account) return noStoreJson({ ok: false, error: "Firestore isn't connected." }, 409);
        const url = new URL(request.url);
        try {
          const id = url.searchParams.get("id") ?? "";
          if (url.searchParams.get("report") === "1") {
            const phase = url.searchParams.get("phase") === "delivery" ? "delivery" : "pickup";
            const job = await getJob(account, id);
            if (str(job, "assignedDriverId") !== auth.driver.id) {
              return noStoreJson({ ok: false, error: "This transport isn't assigned to you." }, 403);
            }
            const bytes = await signedInspectionPdf(account, job, phase);
            if (!bytes) return noStoreJson({ ok: false, error: "That inspection isn't signed yet." }, 404);
            return new Response(bytes, { headers: { "content-type": "application/pdf", "cache-control": "no-store" } });
          }
          if (id) {
            const phase = url.searchParams.get("phase") === "delivery" ? "delivery" : "pickup";
            const board = await driverBoard(account, auth.driver.id, new URL(request.url).origin);
            const job = board.assigned.find((item) => item.id === id);
            if (!job) return noStoreJson({ ok: false, error: "This transport isn't assigned to you." }, 403);
            const draft = await readInspection(account, id, phase);
            return noStoreJson({ ok: true, job, draft });
          }
          return noStoreJson({ ok: true, ...(await driverBoard(account, auth.driver.id, new URL(request.url).origin)) });
        } catch (error) {
          return dispatchResponse(error);
        }
      },
      POST: async ({ request }) => {
        const auth = await authorizeDriver(request);
        if (!auth.ok) return auth.response;
        const account = serviceAccount();
        if (!account) return noStoreJson({ ok: false, error: "Firestore isn't connected." }, 409);
        try {
          const body = await readJson(request);
          const id = typeof body.id === "string" ? body.id : "";
          if (body.action === "offer") {
            await decideOffer(account, auth.driver.id, auth.driver.name, id, body.decision === "accept");
            return noStoreJson({ ok: true });
          }
          if (body.action === "status") {
            await advanceJob(account, auth.driver.id, id, typeof body.status === "string" ? body.status : "", {
              label: typeof body.locationLabel === "string" ? body.locationLabel.slice(0, 120) : "",
              latitude: typeof body.latitude === "string" ? body.latitude.slice(0, 20) : "",
              longitude: typeof body.longitude === "string" ? body.longitude.slice(0, 20) : "",
            });
            return noStoreJson({ ok: true });
          }
          return noStoreJson({ ok: false, error: "Unknown action." }, 422);
        } catch (error) {
          return dispatchResponse(error);
        }
      },
    },
  },
});
