import { beforeEach, describe, expect, it, vi } from "vitest";
import { fleetAction } from "@/server/fleet";
import type { FleetUser } from "@/server/fleet";
import { fsCreate, fsGet } from "@/server/store";
import type { serviceAccount } from "@/server/firebase";
import type { DriverProfile } from "@/lib/haul";

vi.mock("@/server/store", async (original) => {
  const actual = await original<typeof import("@/server/store")>();
  return { ...actual, fsGet: vi.fn(), fsCreate: vi.fn() };
});
const account = {} as NonNullable<ReturnType<typeof serviceAccount>>;
const owner: FleetUser = { role: "owner", email: "fixture@example.invalid" };
const driver: FleetUser = { role: "driver", email: "driver@example.invalid", driver: { id: "driver" } as DriverProfile };
const request = {
  action: "createLoad", originCity: "Las Vegas", originState:"NV", destCity:"Henderson", destState:"NV",
  pickupDate:"2026-12-28", deliveryDate:"2026-12-29", equipment:"wedge3", truckId:"truck", driverId:"owner",
  rateCents:10000, loadedMiles:15, deadheadMiles:0,
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fsGet).mockResolvedValue({ id: "truck", updateTime:"", fields:{kind:"truck",status:"available"} });
  vi.mocked(fsCreate).mockResolvedValue({id:"load-id",updateTime:"",fields:{}});
});
describe("additive transport details", () => {
  it("writes the details to the existing authorized fleetLoads collection", async () => {
    await fleetAction(account, owner, { ...request, originStreet:"Fixture pickup", destStreet:"Fixture delivery", originContactName:"Fixture contact", vehicleColor:"Blue", transportNotes:"Fixture notes" }, "https://example.invalid");
    expect(fsCreate).toHaveBeenCalledOnce();
    expect(fsCreate).toHaveBeenCalledWith(account, "fleetLoads", expect.objectContaining({
      originStreet:"Fixture pickup", destStreet:"Fixture delivery", originContactName:"Fixture contact", vehicleColor:"Blue",
      transportNotes:"Fixture notes", status:"booked", createdBy:"fixture@example.invalid",
    }));
  });
  it("retains compatibility with older clients", async () => {
    await fleetAction(account, owner, request, "https://example.invalid");
    expect(fsCreate).toHaveBeenCalledWith(account, "fleetLoads", expect.objectContaining({ originStreet:"", destStreet:"", status:"booked" }));
  });
  it("does not allow drivers to create self-dispatch loads", async () => {
    await expect(fleetAction(account, driver, request, "https://example.invalid")).rejects.toThrow("Only the owner");
    expect(fsCreate).not.toHaveBeenCalled();
  });
});
