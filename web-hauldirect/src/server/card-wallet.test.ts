import { beforeEach, expect, it, vi } from "vitest";
import type { CarrierProfile } from "@/lib/billing";

const mocks = vi.hoisted(() => ({ authorizeFleet: vi.fn(), readProfile: vi.fn() }));
vi.mock("@/server/fleet", () => ({ authorizeFleet: mocks.authorizeFleet }));
vi.mock("@/server/billing", () => ({ readProfile: mocks.readProfile }));
vi.mock("@/server/dispatch", () => ({ dispatchResponse: () => Response.json({ error: "Unavailable" }, { status: 500 }) }));

import { getCardWallet } from "./card-wallet";
const request = new Request("https://rork-hauldirect.vercel.app/api/fleet/card");
const account = { project_id: "hauldirect-16e5a" };
const profile: CarrierProfile = {
  companyName: "Fixture Carrier", driverName: "Owner", phone: "5550000000", email: "example@example.invalid", usdot: "12345", mc: "12345", insurance: "Carrier reported insurance", equipment: "Open trailer",
  paymentLink: "https://example.invalid/private-payment", slug: "fixture", url: "https://rork-hauldirect.vercel.app/c/fixture", logoUrl: "", fleetSize: 2, cardAccent: "blue",
};
beforeEach(() => vi.resetAllMocks());

it.each([401, 403, 409])("denies %s without reading the profile", async (status) => {
  mocks.authorizeFleet.mockResolvedValue({ ok: false, response: Response.json({ error: "Denied" }, { status }) });
  const res = await getCardWallet(request);
  expect(res.status).toBe(status);
  expect(mocks.readProfile).not.toHaveBeenCalled();
});
it.each(["owner", "driver"])("returns a no-store public-facing projection for an authorized %s", async (role) => {
  mocks.authorizeFleet.mockResolvedValue({ ok: true, account, user: { role, driver: { name: "Driver" } } });
  mocks.readProfile.mockResolvedValue({ ...profile, privateNotes: "not shared" });
  const res = await getCardWallet(request);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(mocks.readProfile).toHaveBeenCalledWith(account, "https://rork-hauldirect.vercel.app");
  const { paymentLink: _, ...safe } = profile;
  expect(await res.json()).toEqual({ role, name: role === "driver" ? "Driver" : "", card: safe });
});
it("never invents a card when no carrier profile has been configured", async () => {
  mocks.authorizeFleet.mockResolvedValue({ ok: true, account, user: { role: "owner" } });
  for (const value of [null, { ...profile, slug: "" }]) {
    mocks.readProfile.mockResolvedValue(value);
    expect(await (await getCardWallet(request)).json()).toEqual({ role: "owner", name: "", card: null });
  }
});
