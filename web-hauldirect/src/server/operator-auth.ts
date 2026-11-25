import { checkFirebaseIdToken, operatorEmails } from "@/server/firebase";
import type { VerifiedOperator } from "@/server/firebase";

// Every operator endpoint calls this before touching request data. It checks the caller's Firebase ID token
// (signature, project, expiry) and that the email is on the HD_OPERATOR_EMAILS list. Anyone else — customers,
// and later drivers, who get their own endpoints — receives 401/403 and no data.

export type OperatorAuth = { ok: true; operator: VerifiedOperator } | { ok: false; response: Response };

export function noStoreJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function authorizeOperator(request: Request): Promise<OperatorAuth> {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) {
    return { ok: false, response: noStoreJson({ ok: false, error: "Sign in as an operator.", code: "signed_out" }, 401) };
  }
  const check = await checkFirebaseIdToken(token);
  if (!check.ok) {
    return {
      ok: false,
      response: noStoreJson(
        { ok: false, error: "Your session expired. Sign in again.", code: "session_expired", reason: check.reason },
        401,
      ),
    };
  }
  const operator = check.operator;
  if (!operatorEmails().has(operator.email)) {
    return {
      ok: false,
      response: noStoreJson(
        { ok: false, error: `${operator.email} is not on the HaulDirect operator list.`, code: "not_operator" },
        403,
      ),
    };
  }
  return { ok: true, operator };
}
