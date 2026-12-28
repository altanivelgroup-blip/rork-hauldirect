import { afterEach, describe, expect, it, vi } from "vitest";
import { directoryOf, loadDraft, writeDraft } from "@/lib/transport-workspace";
import type { FleetSnapshot } from "@/lib/fleet";
import { toLoad } from "@/server/fleet-load";

const sample = (id: string, fields: Record<string, string> = {}) => toLoad({ id, fields, updateTime: "" });
const data = (overrides: Partial<FleetSnapshot> = {}): FleetSnapshot => ({
  me: { role: "owner", driverId: "owner", name: "Owner" },
  units: [], drivers: [], loads: [], kpis: null, invoices: [], leads: [], profile: null, sending: { email: false, sms: false },
  ...overrides,
});

afterEach(() => vi.unstubAllGlobals());
describe("restored transport workspace", () => {
  it("keeps existing loads compatible and projects optional full addresses", () => {
    const old = sample("old");
    expect(old.originStreet).toBe("");
    expect(old.pickup.photos).toEqual([]);
    const newer = sample("new", { originStreet: "Fixture A", destStreet: "Fixture B", vehicleColor: "Blue", transportNotes: "Gate" });
    expect(newer).toMatchObject({ originStreet: "Fixture A", destStreet: "Fixture B", vehicleColor: "Blue", transportNotes: "Gate" });
  });
  it("uses real records and combines exact normalized emails, never names alone", () => {
    const loads = [
      sample("one", { contactName: "Dealer", contactEmail: "Dealer@example.invalid" }),
      sample("two", { contactName: "Dealer", contactEmail: "dealer@example.invalid" }),
      sample("three", { contactName: "Dealer", contactEmail: "other@example.invalid" }),
      sample("four"),
    ];
    const directory = directoryOf(data({ loads, leads: [{ id:"lead", contactName:"Dealer", email:"dealer@example.invalid", phone:"", pickup:"", delivery:"", cargo:"", lang:"en", createdAt:"" }] }));
    expect(directory).toHaveLength(2);
    expect(directory.find(c => c.requests === 1)?.loads.map(l => l.id)).toEqual(["one", "two"]);
  });
  it("never exposes the owner directory for a driver", () => {
    expect(directoryOf(data({ me: { role: "driver", driverId: "driver", name: "Driver" }, loads: [sample("one", { contactName:"Dealer" })] }))).toEqual([]);
  });
  it("isolates tab drafts by authenticated user and clears completed drafts", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    });
    const draft = { values: { originCity: "Fixture" }, contact: { contactName: "", contactEmail: "", contactPhone: "", contactLang: "en", autoSend: false }, updatedAt: "2026-12-27T00:00:00Z" };
    expect(writeDraft("owner", draft)).toBe(true);
    expect(loadDraft("owner")).toEqual(draft);
    expect(loadDraft("other")).toBeNull();
    expect(writeDraft("owner", null)).toBe(true);
    expect(loadDraft("owner")).toBeNull();
  });
  it("does not interrupt the form if the browser disables storage", () => {
    vi.stubGlobal("sessionStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    expect(loadDraft("owner")).toBeNull();
    expect(writeDraft("owner", { values: {}, contact: { contactName: "", contactEmail: "", contactPhone: "", contactLang: "en", autoSend: false }, updatedAt: "" })).toBe(false);
  });
});
