import { createFileRoute } from "@tanstack/react-router";

import { markViewed, publicInvoice, publicInvoiceKey } from "@/server/billing";
import { noStoreJson } from "@/server/operator-auth";
import { fileResponse, withAccount } from "@/server/public-api";

// The id is a long random token, so holding the link is the permission to view this one invoice.
export const Route = createFileRoute("/api/public/invoice/$id")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        withAccount(async (account) => {
          const url = new URL(request.url);
          const key = url.searchParams.get("key");
          if (key) return fileResponse(await publicInvoiceKey(account, params.id, key));
          return noStoreJson(await publicInvoice(account, params.id, url.origin));
        }),
      POST: ({ params }) =>
        withAccount(async (account) => {
          await markViewed(account, params.id);
          return noStoreJson({ ok: true });
        }),
    },
  },
});
