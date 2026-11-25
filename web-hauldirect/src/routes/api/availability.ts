import { createFileRoute } from "@tanstack/react-router";

import { DATE_PATTERN, eachDate } from "@/lib/haul";
import { publicAvailability } from "@/server/dispatch";
import { serviceAccount } from "@/server/firebase";
import { noStoreJson } from "@/server/operator-auth";

// Public pickup calendar. Open, Limited, or Booked only — never another customer's name, route, or appointment.
export const Route = createFileRoute("/api/availability")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const from = url.searchParams.get("from") ?? "";
        const to = url.searchParams.get("to") ?? "";
        if (!DATE_PATTERN.test(from) || !DATE_PATTERN.test(to) || to < from || eachDate(from, to).length > 62) {
          return noStoreJson({ ok: false, error: "Choose a date range of 62 days or less." }, 422);
        }
        const account = serviceAccount();
        if (!account) return noStoreJson({ ok: true, mode: "demo", days: eachDate(from, to).map((date) => ({ date, state: "open" })) });
        try {
          const days = await publicAvailability(account, from, to);
          return noStoreJson({ ok: true, mode: "live", days });
        } catch (error) {
          console.error("availability failed", error);
          return noStoreJson({ ok: false, error: "Couldn't load the calendar. Try again shortly." }, 502);
        }
      },
    },
  },
});
