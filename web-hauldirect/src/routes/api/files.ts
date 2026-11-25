import { createFileRoute } from "@tanstack/react-router";

import { authorizeDriver } from "@/server/driver-auth";
import { getJob } from "@/server/dispatch";
import { serviceAccount } from "@/server/firebase";
import { authorizeOperator, noStoreJson } from "@/server/operator-auth";
import { getFile, str } from "@/server/store";

// Photos and signatures stay private. Operators can open any inspection file; a driver only their own.
export const Route = createFileRoute("/api/files")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const key = new URL(request.url).searchParams.get("key") ?? "";
        const match = /^inspections\/([A-Za-z0-9]{8,40})\/(pickup|delivery)\/[A-Za-z0-9._-]{1,80}$/.exec(key);
        if (!match) return noStoreJson({ ok: false, error: "That file isn't available." }, 404);
        const account = serviceAccount();
        if (!account) return noStoreJson({ ok: false, error: "Files aren't connected." }, 404);
        const operator = await authorizeOperator(request);
        if (!operator.ok) {
          const driver = await authorizeDriver(request);
          if (!driver.ok) return driver.response;
          const job = await getJob(account, match[1] ?? "");
          if (str(job, "assignedDriverId") !== driver.driver.id) {
            return noStoreJson({ ok: false, error: "That file isn't on your load." }, 403);
          }
        }
        const file = await getFile(key);
        if (!file) return noStoreJson({ ok: false, error: "That file isn't available." }, 404);
        return new Response(file.bytes, {
          headers: { "content-type": file.contentType, "cache-control": "private, max-age=300" },
        });
      },
    },
  },
});
