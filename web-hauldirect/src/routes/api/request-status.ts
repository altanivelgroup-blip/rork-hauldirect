import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { REQUEST_DECISIONS } from "@/lib/transport-request";
import type { DecisionResponse } from "@/lib/transport-request";
import { confirmRequest, DispatchError, dispatchResponse } from "@/server/dispatch";
import { getTransportRequestStatus, serviceAccount, setTransportRequestStatus } from "@/server/firebase";
import { authorizeOperator, noStoreJson } from "@/server/operator-auth";

// POST /api/request-status — an operator confirms or declines a customer's request.
// Body: { id, status: "confirmed" | "declined" }. Only requests that are still "new" can be decided, and the
// write is conditional on the document not having changed, so two operators can't overwrite each other.

const bodySchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  status: z.enum(REQUEST_DECISIONS),
});

async function handle(request: Request): Promise<Response> {
  const auth = await authorizeOperator(request);
  if (!auth.ok) return auth.response;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return noStoreJson({ ok: false, error: "Send JSON." } satisfies DecisionResponse, 400);
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return noStoreJson({ ok: false, error: "Choose confirm or decline for a request." } satisfies DecisionResponse, 422);
  }
  const { id, status } = parsed.data;

  const account = serviceAccount();
  if (!account) {
    return noStoreJson(
      { ok: false, error: "Firestore isn't connected, so requests can't be updated.", code: "demo" } satisfies DecisionResponse,
      409,
    );
  }

  try {
    const current = await getTransportRequestStatus(account, id);
    if (!current) {
      return noStoreJson({ ok: false, error: "That request no longer exists.", code: "not_found" } satisfies DecisionResponse, 404);
    }
    if (current.status !== "new") {
      return noStoreJson(
        {
          ok: false,
          error: `This request was already ${current.status}.`,
          code: "already_decided",
          status: current.status,
        } satisfies DecisionResponse,
        409,
      );
    }
    if (status === "confirmed") {
      try {
        const confirmed = await confirmRequest(account, id, auth.operator.email);
        return noStoreJson({
          ok: true,
          id,
          status,
          decidedAt: confirmed.decidedAt,
          decidedBy: auth.operator.email,
        } satisfies DecisionResponse);
      } catch (error) {
        if (error instanceof DispatchError) return dispatchResponse(error);
        throw error;
      }
    }
    const result = await setTransportRequestStatus(account, id, status, auth.operator.email, current.updateTime);
    if (!result.ok) {
      return noStoreJson(
        { ok: false, error: "Another operator just updated this request. Refresh to see it.", code: "conflict" } satisfies DecisionResponse,
        409,
      );
    }
    return noStoreJson({
      ok: true,
      id,
      status,
      decidedAt: result.decidedAt,
      decidedBy: auth.operator.email,
    } satisfies DecisionResponse);
  } catch (error) {
    console.error("request status update failed", error);
    return noStoreJson({ ok: false, error: "Couldn't update the request. Try again shortly." } satisfies DecisionResponse, 502);
  }
}

export const Route = createFileRoute("/api/request-status")({
  server: { handlers: { POST: ({ request }) => handle(request) } },
});
