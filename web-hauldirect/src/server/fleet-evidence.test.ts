import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptySignoff } from "@/lib/fleet";
import type { LoadStatus, Signoff } from "@/lib/fleet";
import type { FsDoc, FieldValue } from "@/server/store";
import type { FleetUser } from "@/server/fleet";

const mock = vi.hoisted(() => ({
  doc: null as FsDoc | null,
  patch: vi.fn(),
  put: vi.fn(),
  autoSend: vi.fn(),
}));
vi.mock("@/server/store", async importOriginal => {
  const actual = await importOriginal<typeof import("@/server/store")>();
  return {
    ...actual,
    fsGet: vi.fn(async () => mock.doc),
    putFile: mock.put,
    withTx: vi.fn(async (_account, work) => work({
      get: async () => mock.doc,
      patch: (_collection: string, _id: string, changes: Record<string, FieldValue>) => {
        mock.patch(changes);
        if (mock.doc) Object.assign(mock.doc.fields, changes);
      },
    })),
  };
});
vi.mock("@/server/billing", async importOriginal => ({
  ...await importOriginal<typeof import("@/server/billing")>(),
  autoSend: mock.autoSend,
}));

import { fleetAction, saveFleetFile, fleetFileKey } from "@/server/fleet";
import { signoffs } from "@/server/fleet-load";
const account = {} as Parameters<typeof fleetAction>[0]; // store is mocked; no credentials or network
const owner: FleetUser = { role: "owner", email: "owner@example.invalid" };
const driver = { role: "driver", email: "driver@example.invalid", driver: { id: "assigned" } } as FleetUser;
const outsider = { role: "driver", email: "outside@example.invalid", driver: { id: "unassigned" } } as FleetUser;
const photo = { id: "picture", key: "fleet/test/pickup/picture.jpg", by: owner.email, at: "2026-12-28T12:00:00Z" };
const signed = { signerName: "Actual site contact", signedAt: "2026-12-28T12:01:00Z", signatureKey: "fleet/test/pickup/signature.png" };
const complete: Signoff = { photos: [photo], ...signed };
function load(status: LoadStatus, pickup = emptySignoff(), delivery = emptySignoff()) {
  mock.doc = { id: "test", updateTime: "fixture", fields: { status, driverId: "assigned", signoffsJson: JSON.stringify({ pickup, delivery }) } };
}
const advance = (from: LoadStatus, user: FleetUser = owner) => fleetAction(account, user, { action: "advance", id: "test", from }, "https://example.invalid");
const file = (phase: "pickup" | "delivery", kind: "photo" | "signature", user: FleetUser = owner) => saveFleetFile(account, user, {
  id: "test", phase, kind, signerName: "Authorized customer",
  file: new File([kind === "photo" ? new Uint8Array([255,216,255,224,255,217]) : Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==", "base64"))], kind === "photo" ? "photo.jpg" : "signature.png", {type: kind === "photo" ? "image/jpeg" : "image/png"}),
});

beforeEach(() => {
  mock.doc = null;
  vi.clearAllMocks();
  mock.put.mockResolvedValue(undefined);
  mock.autoSend.mockResolvedValue(undefined);
});
describe("transactional pickup and delivery evidence requirements", () => {
  it("allows heading to pickup before collecting evidence", async () => {
    load("booked");
    await advance("booked");
    expect(mock.doc?.fields.status).toBe("en_route");
    expect(mock.autoSend).not.toHaveBeenCalled();
  });
  it.each([emptySignoff(), { ...emptySignoff(), photos: [photo] }, { ...emptySignoff(), ...signed }])("refuses picked up when either pickup requirement is missing", async pickup => {
    load("en_route", pickup, complete);
    await expect(advance("en_route", driver)).rejects.toMatchObject({ code: "evidence_required", status: 422 });
    expect(mock.patch).not.toHaveBeenCalled();
    expect(mock.doc?.fields.status).toBe("en_route");
  });
  it("permits pickup only once its phase has a photo and signature; no invoice", async () => {
    load("en_route", complete);
    await advance("en_route", driver);
    expect(mock.doc?.fields.status).toBe("in_transit");
    expect(mock.autoSend).not.toHaveBeenCalled();
    await expect(advance("en_route", driver)).rejects.toMatchObject({code:"stale"});
  });
  it.each([emptySignoff(), { ...emptySignoff(), photos: [photo] }, { ...emptySignoff(), ...signed }])("refuses delivery and invoice when delivery evidence is incomplete", async delivery => {
    load("in_transit", complete, delivery);
    await expect(advance("in_transit")).rejects.toMatchObject({ code: "evidence_required", status: 422 });
    expect(mock.doc?.fields.status).toBe("in_transit");
    expect(mock.patch).not.toHaveBeenCalled();
    expect(mock.autoSend).not.toHaveBeenCalled();
  });
  it("records actual delivery and invokes existing invoice path only after valid delivery evidence", async () => {
    load("in_transit", complete, complete);
    await advance("in_transit");
    expect(mock.doc?.fields.status).toBe("delivered");
    expect(mock.doc?.fields.deliveredAt).toEqual(expect.any(String));
    expect(mock.autoSend).toHaveBeenCalledOnce();
  });
  it("does not let an unassigned driver advance or upload evidence", async () => {
    load("en_route", complete);
    await expect(advance("en_route", outsider)).rejects.toMatchObject({status:404});
    await expect(file("pickup", "photo", outsider)).rejects.toMatchObject({status:404});
    expect(mock.put).not.toHaveBeenCalled();
    expect(mock.patch).not.toHaveBeenCalled();
  });
  it("requires a saved photo before accepting a signature and seals completed evidence", async () => {
    load("en_route");
    await expect(file("pickup","signature")).rejects.toMatchObject({code:"evidence_required"});
    expect(mock.put).not.toHaveBeenCalled();
    await file("pickup","photo");
    const savedPhoto = signoffs(mock.doc!).pickup.photos[0];
    expect(savedPhoto.key).toMatch(/^fleet\/test\/pickup\/.+\.jpg$/);
    expect(signoffs(mock.doc!).delivery.photos).toHaveLength(0);
    await file("pickup","signature");
    const saved = signoffs(mock.doc!).pickup;
    expect(saved.signatureKey).toMatch(/^fleet\/test\/pickup\/.+\.png$/);
    expect(saved.signerName).toBe("Authorized customer");
    expect(saved.signedBy).toBe(owner.email);
    await expect(file("pickup","photo")).rejects.toMatchObject({code:"locked"});
    await expect(file("pickup","signature")).rejects.toMatchObject({code:"locked"});
    expect(signoffs(mock.doc!).pickup).toEqual(saved);
  });
  it("locks delivery before pickup and keeps delivery records separate in transit", async () => {
    load("en_route", complete);
    await expect(file("delivery","photo")).rejects.toMatchObject({status:422});
    expect(mock.put).not.toHaveBeenCalled();
    await advance("en_route");
    await file("delivery","photo", driver);
    await file("delivery","signature", driver);
    expect(signoffs(mock.doc!).pickup).toEqual(complete);
    expect(signoffs(mock.doc!).delivery.signatureKey).toMatch(/^fleet\/test\/delivery\/.+\.png$/);
    await advance("in_transit", driver);
    expect(mock.doc?.fields.status).toBe("delivered");
  });
  it("lets an older signed-without-photo record append one supplemental photo, retaining the original signature", async () => {
    load("en_route", {...emptySignoff(), ...signed});
    await file("pickup","photo");
    const result = signoffs(mock.doc!).pickup;
    expect(result).toMatchObject(signed);
    expect(result.photos).toHaveLength(1);
    await expect(file("pickup","photo")).rejects.toMatchObject({code:"locked"});
    await advance("en_route");
    expect(mock.doc?.fields.status).toBe("in_transit");
  });
});


describe("private evidence hardening", () => {
  it("rejects a forged MIME label, empty image or invalid phase before writing storage", async () => {
    load("en_route");
    const input = { id:"test", phase:"pickup" as const, kind:"photo" as const, signerName:"", file: new File(["fake"],"bad.jpg",{type:"image/jpeg"}) };
    await expect(saveFleetFile(account, driver, input)).rejects.toMatchObject({status:422});
    await expect(saveFleetFile(account, driver, {...input,file:new File([],"empty.jpg",{type:"image/jpeg"})})).rejects.toMatchObject({status:422});
    await expect(saveFleetFile(account, driver, {...input,phase:"invalid" as never})).rejects.toMatchObject({status:422});
    expect(mock.put).not.toHaveBeenCalled(); expect(mock.patch).not.toHaveBeenCalled();
  });
  it("permits private reads only for the owner or assigned driver and a referenced key", async () => {
    load("in_transit", complete);
    await expect(fleetFileKey(account,owner,"test",photo.key)).resolves.toBe(photo.key);
    await expect(fleetFileKey(account,driver,"test",photo.key)).resolves.toBe(photo.key);
    await expect(fleetFileKey(account,outsider,"test",photo.key)).resolves.toBeNull();
    await expect(fleetFileKey(account,driver,"test","fleet/other/private.png")).resolves.toBeNull();
    mock.doc!.fields.driverId="unassigned";
    await expect(fleetFileKey(account,driver,"test",photo.key)).resolves.toBeNull();
  });
  it("does not attach an upload if the driver loses assignment during storage write", async () => {
    load("en_route");
    mock.put.mockImplementationOnce(async()=>{mock.doc!.fields.driverId="unassigned";});
    await expect(file("pickup","photo",driver)).rejects.toMatchObject({status:404});
    expect(mock.patch).not.toHaveBeenCalled();
    expect(signoffs(mock.doc!).pickup.photos).toEqual([]);
  });
  it("does not attach failed storage uploads or allow them to count toward signing",async()=>{
    load("en_route");mock.put.mockRejectedValueOnce(new Error("upload failed"));
    await expect(file("pickup","photo",driver)).rejects.toThrow("upload failed");
    expect(mock.patch).not.toHaveBeenCalled();
    await expect(file("pickup","signature",driver)).rejects.toMatchObject({code:"evidence_required"});
  });
});


describe("owner-only dispatch corrections",()=>{
  const seed=()=>{
    load("booked");
    Object.assign(mock.doc!.fields,{shipmentKind:"freight",originCity:"Las Vegas",originState:"NV",originStreet:"TEST pickup",destCity:"Henderson",destState:"NV",destStreet:"TEST delivery",
      pickupDate:"2026-12-30",deliveryDate:"2026-12-31",deliveryStart:"12:00",deliveryEnd:"14:00",invoiceId:"",rateCents:1000});
  };
  const edit=(before:Record<string,unknown>,changes:Record<string,unknown>,actor:FleetUser=owner)=>fleetAction(account,actor,{action:"editDispatch",id:"test",before,changes},"https://example.invalid");
  it("patches only approved fields transactionally and records the operator",async()=>{
    seed();await edit({deliveryStart:"12:00",destCity:"Henderson"},{deliveryStart:"13:00",destCity:"Boulder City"});
    expect(mock.patch).toHaveBeenCalledOnce();
    expect(mock.patch).toHaveBeenCalledWith({deliveryStart:"13:00",destCity:"Boulder City",clericalEditedBy:owner.email,clericalEditedAt:expect.any(String)});
    expect(mock.doc?.fields.status).toBe("booked");
    expect(mock.doc?.fields.rateCents).toBe(1000);
    expect(mock.autoSend).not.toHaveBeenCalled();
  });
  it("rejects driver attempts, stale edits, tampered fields and corrupt evidence",async()=>{
    seed();
    await expect(edit({destCity:"Henderson"},{destCity:"New"},driver)).rejects.toMatchObject({code:"forbidden"});
    await expect(edit({destCity:"Old"},{destCity:"New"})).rejects.toMatchObject({code:"stale"});
    await expect(edit({status:"booked"},{status:"delivered"})).rejects.toMatchObject({code:"invalid"});
    mock.doc!.fields.signoffsJson="{corrupt";
    await expect(edit({destCity:"Henderson"},{destCity:"New"})).rejects.toMatchObject({code:"locked"});
    expect(mock.patch).not.toHaveBeenCalled();
  });
  it("protects shipment data after pickup evidence but permits delivery scheduling before delivery",async()=>{
    seed();mock.doc!.fields.status="in_transit";mock.doc!.fields.signoffsJson=JSON.stringify({pickup:complete,delivery:emptySignoff()});
    await expect(edit({destCity:"Henderson"},{destCity:"New"})).rejects.toMatchObject({code:"locked"});
    await edit({deliveryStart:"12:00"},{deliveryStart:"13:00"});
    mock.doc!.fields.signoffsJson=JSON.stringify({pickup:complete,delivery:complete});
    await expect(edit({deliveryStart:"13:00"},{deliveryStart:"12:00"})).rejects.toMatchObject({code:"locked"});
    expect(mock.autoSend).not.toHaveBeenCalled();
  });
});
