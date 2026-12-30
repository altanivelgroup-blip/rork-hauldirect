import { beforeEach, expect, it, vi } from "vitest";
import type { FieldValue, FsDoc, Tx } from "@/server/store";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(), list: vi.fn(), tx: vi.fn(),
  data: new Map<string, Record<string, string | number | boolean | null>>(),
}));
vi.mock("@/server/operator-auth", () => ({
  authorizeOperator: mocks.authorize,
  noStoreJson: (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } }),
}));
vi.mock("@/server/firebase", () => ({ serviceAccount: () => ({ project_id: "hauldirect-16e5a" }) }));
vi.mock("@/server/api-input", () => ({ readJson: (r: Request) => r.json() }));
vi.mock("@/server/dispatch", () => {
  class DispatchError extends Error {
    constructor(message: string, readonly code: string, readonly status = 409) { super(message); }
  }
  return { DispatchError, dispatchResponse: (e: DispatchError) => Response.json({ error: e.message, code: e.code }, { status: e.status ?? 502 }) };
});
vi.mock("@/server/store", () => ({
  fsList: mocks.list, withTx: mocks.tx,
  str: (doc: FsDoc | null, name: string) => String(doc?.fields[name] ?? ""),
  flag: (doc: FsDoc | null, name: string) => doc?.fields[name] === true,
}));

import { handleMaintenance } from "./maintenance";
const unit = "truck-1";
const scheduleId = "schedule-1";
const recordId = "record-1";
const doc = (path: string): FsDoc | null => {
  const fields = mocks.data.get(path);
  return fields ? { id: path.split("/")[1], fields: { ...fields }, updateTime: "fixture" } : null;
};
const req = (body?: Record<string, unknown>) => new Request("https://rork-hauldirect.vercel.app/api/fleet/maintenance", body ? {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ unitId: unit, ...body }),
} : { method: "GET" });
const makeSchedule = () => handleMaintenance(req({
  action: "saveSchedule", scheduleId, serviceName: "Oil and filter", intervalMiles: 5000,
  intervalDays: 90, nextDueMiles: 105000, nextDueDate: "2026-04-01",
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.data.clear();
  mocks.data.set("fleetUnits/" + unit, { kind: "truck", unitNumber: "01", status: "available" });
  mocks.authorize.mockResolvedValue({ ok: true, operator: { email: "owner@example.com" } });
  mocks.list.mockImplementation(async (_: unknown, collection: string) => [...mocks.data.keys()].filter(k => k.startsWith(collection + "/")).map(k => doc(k)));
  mocks.tx.mockImplementation(async (_: unknown, run: (tx: Tx) => Promise<unknown>) => {
    const writes: (() => void)[] = [];
    const tx: Tx = {
      get: async (collection, id) => doc(collection + "/" + id),
      queryEqual: async () => [],
      create: (collection, id, fields) => writes.push(() => {
        const key = collection + "/" + id;
        if (mocks.data.has(key)) throw new Error("duplicate fixture");
        mocks.data.set(key, { ...fields });
      }),
      patch: (collection, id, fields: Record<string, FieldValue>) => writes.push(() => {
        const key = collection + "/" + id;
        mocks.data.set(key, { ...mocks.data.get(key), ...fields });
      }),
    };
    const result = await run(tx);
    writes.forEach(write => write());
    return result;
  });
});

it.each([401, 403])("rejects unauthorised reads and writes before accessing Firestore (%s)", async status => {
  mocks.authorize.mockResolvedValue({ ok: false, response: Response.json({}, { status }) });
  expect((await handleMaintenance(req())).status).toBe(status);
  expect((await handleMaintenance(req({ action: "setOdometer", odometerMiles: 10 }))).status).toBe(status);
  expect(mocks.list).not.toHaveBeenCalled();
  expect(mocks.tx).not.toHaveBeenCalled();
});
it("reads registered fleet units without creating maintenance records", async () => {
  const response = await handleMaintenance(req());
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ units: [{ id: unit, odometerMiles: null }], schedules: [], records: [] });
  expect(mocks.data.size).toBe(1);
});
it("stores mileage in the isolated collection, never on fleet units", async () => {
  expect((await handleMaintenance(req({ action: "setOdometer", odometerMiles: 100_000 }))).status).toBe(200);
  expect(mocks.data.get("maintenanceEquipment/" + unit)).toMatchObject({ odometerMiles: 100_000, unitId: unit });
  expect(mocks.data.get("fleetUnits/" + unit)).toEqual({ kind: "truck", unitNumber: "01", status: "available" });
  expect((await handleMaintenance(req({ action: "setOdometer", odometerMiles: 99_000 }))).status).toBe(409);
  expect((await handleMaintenance(req({ action: "setOdometer", unitId: "missing", odometerMiles: 100 }))).status).toBe(404);
});
it("requires a matching interval and due value", async () => {
  expect((await handleMaintenance(req({ action: "saveSchedule", scheduleId, serviceName: "Oil", intervalMiles: 5000 }))).status).toBe(422);
  expect(mocks.data.size).toBe(1);
});
it("logs service, advances the schedule atomically and safely retries the same record", async () => {
  expect((await makeSchedule()).status).toBe(200);
  const body = { action: "recordService", scheduleId, recordId, serviceDate: "2026-01-01", odometerMiles: 100_500, costCents: 13500, notes: "Oil and filter" };
  const response = await handleMaintenance(req(body));
  expect(response.status).toBe(200);
  expect(mocks.data.get("maintenanceSchedules/" + scheduleId)).toMatchObject({ nextDueMiles: 105_500, nextDueDate: "2026-04-01" });
  expect(mocks.data.get("maintenanceRecords/" + recordId)).toMatchObject({ scheduleId, serviceName: "Oil and filter", costCents: 13500 });
  expect(mocks.data.get("maintenanceEquipment/" + unit)).toMatchObject({ odometerMiles: 100_500 });
  expect((await handleMaintenance(req(body))).status).toBe(200);
  expect([...mocks.data.keys()].filter(k => k.startsWith("maintenanceRecords/"))).toHaveLength(1);
  expect(mocks.data.get("fleetUnits/" + unit)).toEqual({ kind: "truck", unitNumber: "01", status: "available" });
});
it("rejects a schedule owned by different equipment and preserves history when archived", async () => {
  await makeSchedule();
  mocks.data.set("fleetUnits/truck-2", { kind: "truck", unitNumber: "02" });
  expect((await handleMaintenance(req({ action: "archiveSchedule", scheduleId, unitId: "truck-2" }))).status).toBe(409);
  expect((await handleMaintenance(req({ action: "archiveSchedule", scheduleId }))).status).toBe(200);
  expect(mocks.data.get("maintenanceSchedules/" + scheduleId)).toMatchObject({ active: false });
});
