import { checkFirebaseIdToken } from "@/server/firebase";
import { driverByEmail } from "@/server/dispatch";
import { serviceAccount } from "@/server/firebase";
import { noStoreJson } from "@/server/operator-auth";
import type { DriverProfile } from "@/lib/haul";

export type DriverAuth =
  | { ok: true; driver: DriverProfile; email: string }
  | { ok: false; response: Response };

export async function authorizeDriver(request: Request): Promise<DriverAuth> {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return { ok: false, response: noStoreJson({ ok: false, error: "Sign in as a driver.", code: "signed_out" }, 401) };
  const check = await checkFirebaseIdToken(token);
  if (!check.ok) {
    return {
      ok: false,
      response: noStoreJson({ ok: false, error: "Your session expired. Sign in again.", code: "session_expired" }, 401),
    };
  }
  const account = serviceAccount();
  if (!account) {
    return { ok: false, response: noStoreJson({ ok: false, error: "Driver sign-in isn't connected yet.", code: "demo" }, 409) };
  }
  const driver = await driverByEmail(account, check.operator.email);
  if (!driver) {
    return {
      ok: false,
      response: noStoreJson(
        { ok: false, error: `${check.operator.email} is not an active HaulDirect driver.`, code: "not_driver" },
        403,
      ),
    };
  }
  return { ok: true, driver, email: check.operator.email };
}
