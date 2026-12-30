import { createFileRoute } from "@tanstack/react-router";

import { dispatchResponse } from "@/server/dispatch";
import { authorizeFleet, fleetDocumentLoad, fleetFileKey, saveFleetFile, snapshot } from "@/server/fleet";
import { noStoreJson } from "@/server/operator-auth";
import { quickEvidenceFileKey, saveQuickEvidenceFile } from "@/server/quick-evidence";
import { renderFleetDocument } from "@/server/fleet-document";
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
          if (url.searchParams.has("document")) {
            const phase = url.searchParams.get("document");
            if ((phase !== "pickup" && phase !== "delivery") || url.searchParams.has("quickEvidence") || url.searchParams.has("key")) return noStoreJson({ok:false,error:"Invalid document request."},422);
            const load = await fleetDocumentLoad(auth.account, auth.user, url.searchParams.get("id") ?? "", phase);
            const bytes = await renderFleetDocument(load, phase);
            const ref = load.reference.replace(/[^A-Za-z0-9_-]/g,"") || "shipment";
            return new Response(bytes,{headers:{"content-type":"application/pdf","cache-control":"private, no-store","content-disposition":'attachment; filename="'+ref+'-'+(phase==="pickup"?"BOL":"POD")+'.pdf"',"x-content-type-options":"nosniff"}});
          }
          const fileKeyScope = url.searchParams.get("quickEvidence") === "1" ? quickEvidenceFileKey : fleetFileKey;
          const key = await fileKeyScope(auth.account, auth.user, url.searchParams.get("id") ?? "", url.searchParams.get("key") ?? "");
          const file = key ? await getFile(key) : null;
          if (!file) return noStoreJson({ ok: false, error: "Not found." }, 404);
          return new Response(file.bytes, {
            headers: { "content-type": file.contentType, "cache-control": "private, max-age=3600" },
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
          const quick = new URL(request.url).searchParams.get("quickEvidence") === "1";
          if (quick) {
            const phase = form.get("phase"), kind = form.get("kind");
            if ((phase !== "pickup" && phase !== "delivery") || (kind !== "photo" && kind !== "signature")) return noStoreJson({ok:false,error:"Invalid evidence phase or type."},422);
            return noStoreJson(await saveQuickEvidenceFile(auth.account, auth.user, {id:String(form.get("id")??""),phase,kind,signerName:String(form.get("signerName")??""),file}));
          }
          await saveFleetFile(auth.account, auth.user, {
            id: String(form.get("id") ?? ""),
            phase: form.get("phase") === "delivery" ? "delivery" : "pickup",
            kind: form.get("kind") === "signature" ? "signature" : "photo",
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
