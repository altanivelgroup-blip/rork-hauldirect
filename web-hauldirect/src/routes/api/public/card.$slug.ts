import { createFileRoute } from "@tanstack/react-router";

import { readJson } from "@/server/api-input";
import { createLead, logoKey, publicCard, vcard } from "@/server/billing";
import { noStoreJson } from "@/server/operator-auth";
import { fileResponse, withAccount } from "@/server/public-api";

// GET: the public card (?vcf=1 contact file, ?logo=1 image). POST: a direct load request.
export const Route = createFileRoute("/api/public/card/$slug")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        withAccount(async (account) => {
          const url = new URL(request.url);
          if (url.searchParams.has("logo")) return fileResponse(await logoKey(account, params.slug));
          if (url.searchParams.has("vcf")) {
            return new Response(await vcard(account, params.slug, url.origin), {
              headers: { "content-type": "text/vcard; charset=utf-8", "content-disposition": `attachment; filename="${params.slug.replace(/[^a-z0-9-]/g, "")}.vcf"` },
            });
          }
          return noStoreJson(await publicCard(account, params.slug, url.origin));
        }),
      POST: ({ request, params }) =>
        withAccount(async (account) => {
          const body = await readJson(request);
          // Honeypot: bots fill the hidden field and nothing is stored.
          if (typeof body.website === "string" && body.website.trim()) return noStoreJson({ ok: true });
          await createLead(account, params.slug, body);
          return noStoreJson({ ok: true }, 201);
        }),
    },
  },
});
