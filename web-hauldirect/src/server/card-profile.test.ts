import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), create: vi.fn(), list: vi.fn() }));
vi.mock("@/server/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/store")>();
  return { ...actual, fsGet: mocks.get, fsList: mocks.list,
    withTx: (_: unknown, callback: (tx: unknown) => unknown) => callback({ get: mocks.get, patch: mocks.patch, create: mocks.create }),
  };
});
import { publicCard, readProfile, saveProfile } from "./billing";
import { fleetAction } from "./fleet";
const account = { project_id: "hauldirect-16e5a", client_email: "fixture@example.invalid", private_key: "fixture" };
const doc = { id: "main", updateTime: "fixture-time", fields: { companyName: "Fixture Carrier", slug: "saved-slug", logoKey: "", cardAccent: "blue" } };
const origin = "https://rork-hauldirect.vercel.app";
beforeEach(() => { vi.resetAllMocks(); mocks.get.mockResolvedValue(doc); mocks.list.mockResolvedValue([]); });

it("persists only the chosen allowlisted color, preserves the existing card slug", async () => {
  await saveProfile(account, { companyName: "Fixture renamed", cardAccent: "emerald" }, "");
  expect(mocks.patch).toHaveBeenCalledOnce();
  const [, , fields, time] = mocks.patch.mock.calls[0];
  expect(fields.cardAccent).toBe("emerald");
  expect(fields).not.toHaveProperty("slug");
  expect(time).toBe("fixture-time");
});
it("legacy iOS saves leave the previously saved theme intact", async () => {
  await saveProfile(account, { companyName: "Fixture Carrier" }, "");
  expect(mocks.patch.mock.calls[0][2]).not.toHaveProperty("cardAccent");
});
it("invalid color is normalized, never saved as arbitrary CSS", async () => {
  await saveProfile(account, { companyName: "Fixture Carrier", cardAccent: "url(evil)" }, "");
  expect(mocks.patch.mock.calls[0][2].cardAccent).toBe("gold");
});
it("uses the same stored theme for the authenticated and customer-facing cards", async () => {
  expect((await readProfile(account, origin))?.cardAccent).toBe("blue");
  expect((await publicCard(account, "saved-slug", origin)).cardAccent).toBe("blue");
  expect((await publicCard(account, "saved-slug", origin)).url).toBe(origin + "/c/saved-slug");
});
it("old profile without a theme is gold", async () => {
  const { cardAccent: _, ...fields } = doc.fields;
  mocks.get.mockResolvedValue({ ...doc, fields });
  expect((await readProfile(account, origin))?.cardAccent).toBe("gold");
});
it("active drivers cannot save or change the owner's carrier profile", async () => {
  await expect(fleetAction(account, { role: "driver", driver: { id: "driver" } as never, email: "driver@example.invalid" }, { action: "saveProfile", companyName: "Unauthorized", cardAccent: "red" }, origin)).rejects.toThrow("Only the owner");
  expect(mocks.patch).not.toHaveBeenCalled();
  expect(mocks.create).not.toHaveBeenCalled();
});
