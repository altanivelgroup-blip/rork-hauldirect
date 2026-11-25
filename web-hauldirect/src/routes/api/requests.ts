import { createFileRoute } from "@tanstack/react-router";

import { digitsOnly, transportRequestSchema } from "@/lib/transport-request";
import type { SubmitResponse } from "@/lib/transport-request";
import { assertDateOpen, DispatchError } from "@/server/dispatch";
import { createTransportRequest, listTransportRequests, serviceAccount } from "@/server/firebase";
import { authorizeOperator } from "@/server/operator-auth";
import { lookupZip } from "@/server/lookups";

// POST /api/requests — the public Request Transport form (no login). The server validates the request and,
// when the Firebase service account is connected, writes it to Firestore. Without it, the request is checked
// and answered with mode "demo" and nothing is stored.
//
// GET /api/requests — the operator dashboard. Needs a Firebase ID token of hauldirect-16e5a for an email
// listed in HD_OPERATOR_EMAILS.

const REFERENCE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function newReference(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let code = "";
  for (const b of bytes) code += REFERENCE_ALPHABET[b % REFERENCE_ALPHABET.length];
  return `HDR-${code}`;
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

async function handlePost(request: Request): Promise<Response> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > 16_000) return json({ ok: false, error: "Request is too large." } satisfies SubmitResponse, 413);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "Send the form as JSON." } satisfies SubmitResponse, 400);
  }

  const reference = newReference();
  const account = serviceAccount();

  // Honeypot: a field people never see. Bots that fill it get a normal-looking answer and nothing is stored.
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return json({ ok: true, mode: account ? "live" : "demo", reference } satisfies SubmitResponse);
  }

  const parsed = transportRequestSchema.safeParse(body);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      fieldErrors[key] ??= issue.message;
    }
    return json({ ok: false, error: "Check the highlighted fields.", fieldErrors } satisfies SubmitResponse, 422);
  }
  const input = parsed.data;

  if (!account) {
    return json({ ok: true, mode: "demo", reference } satisfies SubmitResponse);
  }

  try {
    await assertDateOpen(account, input.pickupDate);
  } catch (error) {
    if (error instanceof DispatchError && error.code === "booked") {
      return json(
        {
          ok: false,
          error: error.message,
          fieldErrors: { pickupDate: "That day is booked. Choose an open or limited day." },
        } satisfies SubmitResponse,
        422,
      );
    }
    console.error("availability check failed", error);
    return json({ ok: false, error: "Couldn't check that date. Try again in a minute." } satisfies SubmitResponse, 502);
  }

  const [pickupPlace, deliveryPlace] = await Promise.all([lookupZip(input.pickupZip), lookupZip(input.deliveryZip)]);
  const testRun =
    body.testRun === "dispatch-preview" && input.contactName.trim().startsWith("TEST") ? "dispatch-preview" : undefined;

  try {
    await createTransportRequest(account, {
      reference,
      status: "new",
      vehicleYear: Number(input.vehicleYear),
      vehicleMake: input.vehicleMake.trim(),
      vehicleModel: input.vehicleModel.trim(),
      vin: input.vin.trim() === "" ? null : input.vin.trim().toUpperCase(),
      pickupZip: input.pickupZip,
      pickupPlace,
      deliveryZip: input.deliveryZip,
      deliveryPlace,
      pickupDate: input.pickupDate,
      contactName: input.contactName.trim(),
      contactPhone: digitsOnly(input.contactPhone),
      contactEmail: input.contactEmail.trim().toLowerCase(),
      testRun,
    });
  } catch (error) {
    console.error("transport request write failed", error);
    return json(
      { ok: false, error: "We couldn't send your request right now. Please try again in a minute." } satisfies SubmitResponse,
      502,
    );
  }

  return json({ ok: true, mode: "live", reference } satisfies SubmitResponse, 201);
}

async function handleGet(request: Request): Promise<Response> {
  const auth = await authorizeOperator(request);
  if (!auth.ok) return auth.response;
  const { operator } = auth;

  const account = serviceAccount();
  if (!account) {
    return json({ mode: "demo", operator: operator.email, requests: [] });
  }
  try {
    const requests = await listTransportRequests(account);
    return json({ mode: "live", operator: operator.email, requests });
  } catch (error) {
    console.error("transport request list failed", error);
    return json({ error: "Couldn't load requests from Firestore. Try again shortly." }, 502);
  }
}

export const Route = createFileRoute("/api/requests")({
  server: {
    handlers: {
      POST: ({ request }) => handlePost(request),
      GET: ({ request }) => handleGet(request),
    },
  },
});
