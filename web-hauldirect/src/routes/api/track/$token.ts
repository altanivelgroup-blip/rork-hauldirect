import { createFileRoute } from "@tanstack/react-router";

import { dispatchResponse, getJob, trackingByToken } from "@/server/dispatch";
import { serviceAccount } from "@/server/firebase";
import { signedInspectionPdf } from "@/server/inspection-pdf";
import { noStoreJson } from "@/server/operator-auth";

export const Route = createFileRoute("/api/track/$token")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const account = serviceAccount();
        if (!account) return noStoreJson({ ok: false, error: "Tracking isn't available." }, 404);
        try {
          const found = await trackingByToken(account, params.token);
          if (found.kind === "missing") return noStoreJson({ ok: false, error: "This tracking link is not valid." }, 404);
          if (found.kind === "expired") return noStoreJson({ ok: false, error: "This tracking link has expired.", code: "expired" }, 410);
          const url = new URL(request.url);
          if (url.searchParams.get("report") === "1") {
            if (!found.view.hasReport) return noStoreJson({ ok: false, error: "The inspection report isn't shared." }, 404);
            const phase = url.searchParams.get("phase") === "delivery" ? "delivery" : "pickup";
            const job = await getJob(account, found.id);
            const bytes = await signedInspectionPdf(account, job, phase);
            if (!bytes) return noStoreJson({ ok: false, error: "That report isn't ready." }, 404);
            return new Response(bytes, {
              headers: { "content-type": "application/pdf", "cache-control": "no-store" },
            });
          }
          return noStoreJson({ ok: true, tracking: found.view });
        } catch (error) {
          return dispatchResponse(error);
        }
      },
    },
  },
});
