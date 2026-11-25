import { createFileRoute } from "@tanstack/react-router";

import { decodeVin } from "@/server/lookups";

// GET /api/vin/:vin — decodes a VIN with NHTSA vPIC for the optional VIN field.
export const Route = createFileRoute("/api/vin/$vin")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const vin = params.vin.toUpperCase();
        try {
          const result = await decodeVin(vin);
          if (!result) return Response.json({ error: "NHTSA couldn't decode this VIN." }, { status: 404 });
          return Response.json(result, { headers: { "cache-control": "public, max-age=86400" } });
        } catch (error) {
          console.error("vin decode failed", error);
          return Response.json({ error: "VIN lookup is unavailable right now." }, { status: 502 });
        }
      },
    },
  },
});
