import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ authorize: vi.fn(), get: vi.fn(), transaction: vi.fn(), patch: vi.fn(), create: vi.fn() }));
vi.mock("@/server/fleet", () => ({ authorizeFleet: mocks.authorize }));
vi.mock("@/server/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/store")>();
  return { ...actual, fsGet: mocks.get, withTx: mocks.transaction };
});
import { handleAppearance } from "./appearance";
const account = { project_id: "hauldirect-16e5a" };
const auth = (role: "owner" | "driver") => ({ ok: true, account, user: { role } });
const request = (method = "GET", accent?: unknown) => new Request("https://rork-hauldirect.vercel.app/api/fleet/appearance", { method, ...(method === "POST" ? { body: JSON.stringify({ accent }), headers: { "content-type": "application/json" } } : {}) });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.authorize.mockResolvedValue(auth("owner"));
  mocks.get.mockResolvedValue(null);
  mocks.transaction.mockImplementation(async (_: unknown, cb: (tx: unknown) => Promise<void>) => cb({ get: mocks.get, patch: mocks.patch, create: mocks.create }));
});

it.each([401,403])("unauthorized %s cannot read or write appearance", async status => {
  mocks.authorize.mockImplementation(() => ({ ok: false, response: Response.json({}, { status }) }));
  expect((await handleAppearance(request())).status).toBe(status);
  expect((await handleAppearance(request("POST", "blue"))).status).toBe(status);
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.transaction).not.toHaveBeenCalled();
});
it("new workspace defaults to gold without creating a record", async () => {
  const res = await handleAppearance(request());
  expect(await res.json()).toEqual({ accent: "gold", role: "owner" });
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(mocks.get).toHaveBeenCalledWith(account, "fleetAppearance", "main");
  expect(mocks.transaction).not.toHaveBeenCalled();
});
it("owner writes only the isolated appearance field, even without a carrier profile", async () => {
  expect(await (await handleAppearance(request("POST", "blue"))).json()).toEqual({ accent: "blue", role: "owner" });
  expect(mocks.create).toHaveBeenCalledWith("fleetAppearance", "main", { accent: "blue" });
  expect(mocks.patch).not.toHaveBeenCalled();
});
it("later changes patch only accent and drivers read the shared saved color", async () => {
  mocks.get.mockResolvedValue({ id: "main", updateTime: "fixture", fields: { accent: "blue" } });
  await handleAppearance(request("POST", "emerald"));
  expect(mocks.patch).toHaveBeenCalledWith("fleetAppearance", "main", { accent: "emerald" }, "fixture");
  mocks.get.mockResolvedValue({ id: "main", fields: { accent: "emerald" } });
  mocks.authorize.mockResolvedValue(auth("driver"));
  expect(await (await handleAppearance(request())).json()).toEqual({ accent: "emerald", role: "driver" });
  expect((await handleAppearance(request("POST", "red"))).status).toBe(403);
  expect(mocks.transaction).toHaveBeenCalledTimes(1);
});
it.each(["constructor", "__proto__", "url(evil)", "", undefined, {}])("rejects invalid palette %s without writing", async accent => {
  expect((await handleAppearance(request("POST", accent))).status).toBe(422);
  expect(mocks.transaction).not.toHaveBeenCalled();
});
