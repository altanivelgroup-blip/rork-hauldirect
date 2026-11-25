import { createServerFn } from "@tanstack/react-start";

import type { PublicConfig } from "@/lib/transport-request";

// Whether submissions are live or demo-only, and the public Firebase web config, read on the server at request time.
export const getPublicConfig = createServerFn({ method: "GET" }).handler(async (): Promise<PublicConfig> => {
  const { publicConfig } = await import("@/server/firebase");
  return publicConfig();
});
