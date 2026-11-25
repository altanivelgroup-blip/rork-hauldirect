import { createFileRoute } from "@tanstack/react-router";

import { jobInput, readJson } from "@/server/api-input";
import {
  assignOwner,
  cancelJob,
  createOwnerJob,
  deleteTestDriver,
  deleteTestJob,
  dispatchResponse,
  getJob,
  issueTracking,
  offerJob,
  operatorJobDetail,
  reschedule,
  setShareInspection,
  unassign,
} from "@/server/dispatch";
import { signedInspectionPdf } from "@/server/inspection-pdf";
import { serviceAccount } from "@/server/firebase";
import { authorizeOperator, noStoreJson } from "@/server/operator-auth";

function originOf(request: Request): string {
  return new URL(request.url).origin;
}

export const Route = createFileRoute("/api/operator/jobs")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await authorizeOperator(request);
        if (!auth.ok) return auth.response;
        const account = serviceAccount();
        if (!account) return noStoreJson({ ok: false, error: "Firestore isn't connected." }, 409);
        const url = new URL(request.url);
        const id = url.searchParams.get("id") ?? "";
        const phase = url.searchParams.get("phase") === "delivery" ? "delivery" : "pickup";
        if (!/^[A-Za-z0-9]{8,40}$/.test(id)) return noStoreJson({ ok: false, error: "Choose a transport." }, 422);
        try {
          const job = await getJob(account, id);
          if (url.searchParams.get("report") === "1") {
            const bytes = await signedInspectionPdf(account, job, phase);
            if (!bytes) return noStoreJson({ ok: false, error: "That inspection isn't signed yet." }, 404);
            return new Response(bytes, {
              headers: {
                "content-type": "application/pdf",
                "content-disposition": `inline; filename="${id}-${phase}.pdf"`,
                "cache-control": "no-store",
              },
            });
          }
          return noStoreJson({ ok: true, job: operatorJobDetail(job, originOf(request)) });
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
          const action = typeof body.action === "string" ? body.action : "create";
          if (action === "create") {
            const testRun = body.testRun === "dispatch-preview" && typeof body.contactName === "string" && body.contactName.startsWith("TEST") ? "dispatch-preview" : "";
            const created = await createOwnerJob(account, auth.operator.email, jobInput(body, testRun));
            return noStoreJson({ ok: true, ...created });
          }
          const id = typeof body.id === "string" ? body.id : "";
          if (!/^[A-Za-z0-9]{8,40}$/.test(id)) return noStoreJson({ ok: false, error: "Choose a transport." }, 422);
          if (action === "offer") {
            const driverId = typeof body.driverId === "string" ? body.driverId : "";
            const pay = Number(body.payCents);
            if (!/^[A-Za-z0-9]{8,40}$/.test(driverId)) return noStoreJson({ ok: false, error: "Choose a driver." }, 422);
            await offerJob(account, id, driverId, Number.isInteger(pay) && pay >= 0 ? pay : 0);
            return noStoreJson({ ok: true });
          }
          if (action === "assign-owner") {
            await assignOwner(account, id, auth.operator.email);
            return noStoreJson({ ok: true });
          }
          if (action === "unassign") {
            await unassign(account, id);
            return noStoreJson({ ok: true });
          }
          if (action === "cancel") {
            await cancelJob(account, id);
            return noStoreJson({ ok: true });
          }
          if (action === "reschedule") {
            await reschedule(account, id, typeof body.pickupDate === "string" ? body.pickupDate : "");
            return noStoreJson({ ok: true });
          }
          if (action === "tracking") {
            const url = await issueTracking(account, id, originOf(request), body.revoke === true);
            return noStoreJson({ ok: true, trackingUrl: url });
          }
          if (action === "share") {
            await setShareInspection(account, id, body.share === true);
            return noStoreJson({ ok: true });
          }
          if (action === "delete-test") {
            await deleteTestJob(account, id);
            return noStoreJson({ ok: true });
          }
          if (action === "delete-test-driver") {
            await deleteTestDriver(account, id);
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
