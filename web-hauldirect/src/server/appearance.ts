import type { CardAccent } from "@/lib/card-theme";
import { CARD_THEMES, normalizeCardAccent } from "@/lib/card-theme";
import { readJson } from "@/server/api-input";
import { dispatchResponse } from "@/server/dispatch";
import { authorizeFleet } from "@/server/fleet";
import { noStoreJson } from "@/server/operator-auth";
import { fsGet, str, withTx } from "@/server/store";

const COLLECTION = "fleetAppearance";
const ID = "main";

export type Appearance = { accent: CardAccent; role: "owner" | "driver" };

// This is an isolated branding document for HaulDirect's existing single-carrier workspace.
// No other settings, profile, load, auth or storage records are modified.
export async function handleAppearance(request: Request): Promise<Response> {
  try {
    const auth = await authorizeFleet(request);
    if (!auth.ok) return auth.response;
    if (request.method === "GET") {
      const doc = await fsGet(auth.account, COLLECTION, ID);
      return noStoreJson({ accent: normalizeCardAccent(str(doc, "accent")), role: auth.user.role } satisfies Appearance);
    }
    if (request.method !== "POST") return noStoreJson({ error: "Method not allowed." }, 405);
    if (auth.user.role !== "owner") return noStoreJson({ error: "Only the carrier owner can change the workspace appearance." }, 403);
    const body = await readJson(request);
    if (typeof body.accent !== "string" || !Object.hasOwn(CARD_THEMES, body.accent)) {
      return noStoreJson({ error: "Choose one of the six available colors." }, 422);
    }
    const accent = normalizeCardAccent(body.accent);
    await withTx(auth.account, async (tx) => {
      const doc = await tx.get(COLLECTION, ID);
      if (doc) tx.patch(COLLECTION, ID, { accent }, doc.updateTime);
      else tx.create(COLLECTION, ID, { accent });
    });
    return noStoreJson({ accent, role: "owner" } satisfies Appearance);
  } catch (error) {
    return dispatchResponse(error);
  }
}
