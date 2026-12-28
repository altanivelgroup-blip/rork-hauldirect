import type { CardWallet, WalletCard } from "@/lib/billing";
import { readProfile } from "@/server/billing";
import { dispatchResponse } from "@/server/dispatch";
import { authorizeFleet } from "@/server/fleet";
import { noStoreJson } from "@/server/operator-auth";

export async function getCardWallet(request: Request): Promise<Response> {
  try {
    const auth = await authorizeFleet(request);
    if (!auth.ok) return auth.response;
    const profile = await readProfile(auth.account, new URL(request.url).origin);
    // Explicit projection: do not leak other profile fields or fleet data.
    const card: WalletCard | null = profile && profile.companyName && profile.slug ? {
      companyName: profile.companyName,
      driverName: profile.driverName,
      phone: profile.phone,
      email: profile.email,
      usdot: profile.usdot,
      mc: profile.mc,
      insurance: profile.insurance,
      equipment: profile.equipment,
      slug: profile.slug,
      url: profile.url,
      logoUrl: profile.logoUrl,
      fleetSize: profile.fleetSize,
      cardAccent: profile.cardAccent,
    } : null;
    const result: CardWallet = {
      role: auth.user.role,
      name: auth.user.role === "driver" ? auth.user.driver.name : "",
      card,
    };
    return noStoreJson(result);
  } catch (error) {
    return dispatchResponse(error);
  }
}
