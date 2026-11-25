import { createServerFn } from "@tanstack/react-start";

import type { TrackingView } from "@/lib/haul";

export type TrackingResult = { kind: "missing" } | { kind: "expired" } | { kind: "live"; view: TrackingView };

export const getTracking = createServerFn({ method: "GET" })
  .validator((token: unknown) => (typeof token === "string" ? token : ""))
  .handler(async ({ data }): Promise<TrackingResult> => {
    const { serviceAccount } = await import("@/server/firebase");
    const { trackingByToken } = await import("@/server/dispatch");
    const account = serviceAccount();
    if (!account) return { kind: "missing" };
    const found = await trackingByToken(account, data);
    if (found.kind === "live") return { kind: "live", view: found.view };
    return found.kind === "expired" ? { kind: "expired" } : { kind: "missing" };
  });
