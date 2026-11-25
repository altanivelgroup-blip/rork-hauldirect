import { createFileRoute } from "@tanstack/react-router";

import { emptyInspection } from "@/lib/haul";
import type { InspectionDraft } from "@/lib/haul";
import { readJson } from "@/server/api-input";
import { dispatchResponse, saveInspection, saveInspectionFile, signInspection } from "@/server/dispatch";
import { authorizeDriver } from "@/server/driver-auth";
import { serviceAccount } from "@/server/firebase";
import { noStoreJson } from "@/server/operator-auth";

export const Route = createFileRoute("/api/driver/inspection")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authorizeDriver(request);
        if (!auth.ok) return auth.response;
        const account = serviceAccount();
        if (!account) return noStoreJson({ ok: false, error: "Firestore isn't connected." }, 409);
        const type = request.headers.get("content-type") ?? "";
        try {
          if (type.includes("multipart/form-data")) {
            const form = await request.formData();
            const requestId = String(form.get("id") ?? "");
            const phase = form.get("phase") === "delivery" ? "delivery" : "pickup";
            const kind = form.get("kind") === "signature" ? "signature" : "photo";
            const file = form.get("file");
            if (!(file instanceof File)) return noStoreJson({ ok: false, error: "Choose a photo." }, 422);
            if (file.size > 4_500_000) return noStoreJson({ ok: false, error: "That photo is too large." }, 413);
            if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) && kind === "photo") {
              return noStoreJson({ ok: false, error: "Use a JPEG, PNG, or WebP photo." }, 422);
            }
            const photo = await saveInspectionFile(
              account,
              auth.driver.id,
              requestId,
              phase,
              kind,
              String(form.get("photoId") ?? ""),
              String(form.get("label") ?? ""),
              await file.arrayBuffer(),
              file.type || "image/jpeg",
            );
            return noStoreJson({ ok: true, photo });
          }
          const body = await readJson(request);
          const id = typeof body.id === "string" ? body.id : "";
          const phase = body.phase === "delivery" ? "delivery" : "pickup";
          if (body.action === "sign") {
            await signInspection(account, auth.driver.id, id, phase, typeof body.signerName === "string" ? body.signerName : "");
            return noStoreJson({ ok: true });
          }
          const draft = normalizeDraft(body.draft, phase);
          const saved = await saveInspection(account, auth.driver.id, id, draft);
          return noStoreJson({ ok: true, draft: saved });
        } catch (error) {
          return dispatchResponse(error);
        }
      },
    },
  },
});

function normalizeDraft(value: unknown, phase: "pickup" | "delivery"): InspectionDraft {
  const base = emptyInspection(phase);
  if (typeof value !== "object" || value === null) return base;
  const raw = value as Partial<InspectionDraft>;
  return {
    ...base,
    ...raw,
    phase,
    arrivalNote: typeof raw.arrivalNote === "string" ? raw.arrivalNote.slice(0, 500) : "",
    odometer: typeof raw.odometer === "string" ? raw.odometer.replace(/[^\d]/g, "").slice(0, 7) : "",
    vin: typeof raw.vin === "string" ? raw.vin.toUpperCase().slice(0, 17) : "",
    signerName: typeof raw.signerName === "string" ? raw.signerName.slice(0, 80) : "",
    locationLabel: typeof raw.locationLabel === "string" ? raw.locationLabel.slice(0, 120) : "",
    latitude: typeof raw.latitude === "string" ? raw.latitude.slice(0, 20) : "",
    longitude: typeof raw.longitude === "string" ? raw.longitude.slice(0, 20) : "",
    checklist: Array.isArray(raw.checklist) ? raw.checklist.slice(0, 20) : base.checklist,
    pins: Array.isArray(raw.pins) ? raw.pins.slice(0, 40) : [],
    photos: Array.isArray(raw.photos) ? raw.photos.slice(0, 12) : [],
    signed: false,
    signedAt: null,
  };
}
