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

import { fleetAction, saveFleetFile } from "@/server/fleet";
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
const confirm = (phase: "pickup"|"delivery", user: FleetUser = owner, ids?:string[]) => fleetAction(account,user,{action:"confirmEvidence",id:"test",phase,photoIds:ids??signoffs(mock.doc!)[phase].photos.map(p=>p.id)},"https://example.invalid");
const advance = (from: LoadStatus, user: FleetUser = owner) => fleetAction(account, user, { action: "advance", id: "test", from }, "https://example.invalid");
const file = (phase: "pickup" | "delivery", kind: "photo" | "signature", user: FleetUser = owner) => saveFleetFile(account, user, {
  id: "test", phase, kind, signerName: "Authorized customer",
  file: new File([new Uint8Array([1,2,3])], kind === "photo" ? "photo.jpg" : "signature.png", {type: kind === "photo" ? "image/jpeg" : "image/png"}),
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
    await expect(file("pickup","signature")).rejects.toMatchObject({code:"evidence_required"});
    await expect(confirm("pickup",owner,["stale"])).rejects.toMatchObject({code:"stale"});
    await expect(confirm("pickup",outsider)).rejects.toMatchObject({status:404});
    await confirm("pickup",driver);
    expect(signoffs(mock.doc!).pickup.photoConfirmedBy).toBe(driver.email);
    await expect(file("pickup","photo")).rejects.toMatchObject({code:"locked"});
    await file("pickup","signature");
    const saved = signoffs(mock.doc!).pickup;
    expect(saved.signatureKey).toMatch(/^fleet\/test\/pickup\/.+\.png$/);
    expect(saved.signerName).toBe("Authorized customer");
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
    await expect(file("delivery","signature",driver)).rejects.toMatchObject({code:"evidence_required"});
    await confirm("delivery",driver);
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

describe("equipment authorization and stale revision", () => {
  it("does not let an assigned driver create or edit carrier equipment", async () => {
    for (const action of ["addUnit","editUnit"]) {
      await expect(fleetAction(account,driver,{action,id:"truck",kind:"truck",unitNumber:"01"},"https://example.invalid")).rejects.toMatchObject({status:403});
    }
    expect(mock.patch).not.toHaveBeenCalled();
  });
  it("rejects a stale native equipment edit before writing", async () => {
    mock.doc = {id:"truck",updateTime:"current",fields:{kind:"truck",unitNumber:"01",driverId:"owner"}};
    await expect(fleetAction(account,owner,{action:"editUnit",id:"truck",unitNumber:"02",expectedRevision:"old"},"https://example.invalid")).rejects.toMatchObject({code:"stale",status:409});
    expect(mock.patch).not.toHaveBeenCalled();
    expect(mock.doc.fields.unitNumber).toBe("01");
  });
});
