import { dispatchResponse } from "@/server/dispatch";
import { serviceAccount } from "@/server/firebase";
import { noStoreJson } from "@/server/operator-auth";
import { getFile } from "@/server/store";

// Shared by the no-login invoice and card endpoints.
export async function withAccount(run: (account: NonNullable<ReturnType<typeof serviceAccount>>) => Promise<Response>): Promise<Response> {
  const account = serviceAccount();
  if (!account) return noStoreJson({ ok: false, error: "Not connected." }, 503);
  try {
    return await run(account);
  } catch (error) {
    return dispatchResponse(error);
  }
}

export async function fileResponse(key: string | null): Promise<Response> {
  const file = key ? await getFile(key) : null;
  if (!file) return noStoreJson({ ok: false, error: "Not found." }, 404);
  return new Response(file.bytes, {
    headers: { "content-type": file.contentType, "cache-control": "private, max-age=3600", "x-robots-tag": "noindex" },
  });
}
