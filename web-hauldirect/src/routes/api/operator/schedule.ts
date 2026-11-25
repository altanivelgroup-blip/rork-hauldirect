import { createFileRoute } from "@tanstack/react-router";

import { DATE_PATTERN, eachDate } from "@/lib/haul";
import { capacityValue, readJson } from "@/server/api-input";
import { dispatchResponse, operatorSchedule, setBlocked, setCapacity } from "@/server/dispatch";
import { serviceAccount } from "@/server/firebase";
import { authorizeOperator, noStoreJson } from "@/server/operator-auth";

async function accountOr(request: Request) {
  const auth = await authorizeOperator(request);
  if (!auth.ok) return auth;
  const account = serviceAccount();
  if (!account) return { ok: false as const, response: noStoreJson({ ok: false, error: "Firestore isn't connected." }, 409) };
  return { ok: true as const, account, operator: auth.operator };
}

export const Route = createFileRoute("/api/operator/schedule")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await accountOr(request);
        if (!auth.ok) return auth.response;
        const url = new URL(request.url);
        const from = url.searchParams.get("from") ?? "";
        const to = url.searchParams.get("to") ?? "";
        if (!DATE_PATTERN.test(from) || !DATE_PATTERN.test(to) || to < from || eachDate(from, to).length > 62) {
          return noStoreJson({ ok: false, error: "Choose a date range of 62 days or less." }, 422);
        }
        try {
          return noStoreJson({ ok: true, ...(await operatorSchedule(auth.account, from, to)) });
        } catch (error) {
          return dispatchResponse(error);
        }
      },
      POST: async ({ request }) => {
        const auth = await accountOr(request);
        if (!auth.ok) return auth.response;
        try {
          const body = await readJson(request);
          if (body.action === "capacity") {
            await setCapacity(auth.account, capacityValue(body));
            return noStoreJson({ ok: true });
          }
          if (body.action === "block") {
            const date = typeof body.date === "string" ? body.date : "";
            if (!DATE_PATTERN.test(date)) return noStoreJson({ ok: false, error: "Choose a date." }, 422);
            await setBlocked(auth.account, date, body.blocked === true, typeof body.reason === "string" ? body.reason.slice(0, 80) : "", auth.operator.email);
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
