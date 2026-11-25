import { createFileRoute } from "@tanstack/react-router";

import { lookupZip } from "@/server/lookups";

// GET /api/zip/:zip — "City, ST" for a US ZIP code, shown under the ZIP fields.
export const Route = createFileRoute("/api/zip/$zip")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const place = await lookupZip(params.zip);
        if (!place) return Response.json({ place: null }, { status: 404 });
        return Response.json({ place }, { headers: { "cache-control": "public, max-age=604800" } });
      },
    },
  },
});
