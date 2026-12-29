import { beforeEach, describe, expect, it, vi } from "vitest";
import { fleetAction } from "@/server/fleet";
import type { FleetUser } from "@/server/fleet";
import { fsCreate, fsGet } from "@/server/store";
import type { serviceAccount } from "@/server/firebase";
import type { DriverProfile } from "@/lib/haul";
import { toLoad } from "@/server/fleet-load";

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
  it("stores new auto shipment type without freight data", async () => {
    await fleetAction(account, owner, { ...request, shipmentKind:"auto", originStreet:"Test pickup", destStreet:"Test delivery", vin:"1HGCM82633A004352", year:"2003", make:"Honda", model:"Accord", commodity:"Hidden freight", freightWeightLbs:500 }, "https://example.invalid");
    expect(fsCreate).toHaveBeenCalledWith(account, "fleetLoads", expect.objectContaining({shipmentKind:"auto",vin:"1HGCM82633A004352",commodity:""}));
    expect(vi.mocked(fsCreate).mock.calls[0]?.[2]).not.toHaveProperty("freightWeightLbs");
  });
  it("stores and round trips typed freight with no vehicle details", async () => {
    await fleetAction(account, owner, { ...request, shipmentKind:"freight", originStreet:"Test pickup", destStreet:"Test delivery", commodity:"Machinery", freightCategory:"machinery",freightWeightLbs:1200,freightLengthIn:48,freightWidthIn:36,freightHeightIn:30,freightPieces:2,freightPallets:1,freightLoadValue:1000,vin:"1HGCM82633A004352",year:"2003",make:"Honda",model:"Accord" }, "https://example.invalid");
    const fields = vi.mocked(fsCreate).mock.calls[0]![2];
    expect(fields).toMatchObject({shipmentKind:"freight",vin:"",year:"",make:"",model:"",commodity:"Machinery",freightWeightLbs:1200,freightLengthIn:48});
    expect(toLoad({id:"fixture",updateTime:"",fields})).toMatchObject({shipmentKind:"freight",freightWeightLbs:1200,freightPieces:2,freightPallets:1,vin:""});
  });
  it.each([{shipmentKind:"freight",freightCategory:"general",commodity:"Pallets",freightWeightLbs:0},{shipmentKind:"auto",vin:"INVALID"},{shipmentKind:"unknown"}])("rejects invalid typed shipments", async (typed) => {
    await expect(fleetAction(account, owner, {...request,originStreet:"Test pickup",destStreet:"Test delivery",...typed}, "https://example.invalid")).rejects.toThrow();
    expect(fsCreate).not.toHaveBeenCalled();
  });
  it("does not allow drivers to create self-dispatch loads", async () => {
    await expect(fleetAction(account, driver, request, "https://example.invalid")).rejects.toThrow("Only the owner");
    expect(fsCreate).not.toHaveBeenCalled();
  });
});
