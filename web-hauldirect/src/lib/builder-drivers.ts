// Synthetic profiles for the disconnected review only. Never provision Auth users or write Firestore.
import { OWNER_DRIVER } from "@/lib/fleet";
import type { FleetSnapshot } from "@/lib/fleet";
import type { DriverProfile } from "@/lib/haul";
import type { FleetMessage } from "@/lib/fleet-messaging";
import { normalizeMessage } from "@/lib/fleet-messaging";

export type DriverDetails = Pick<DriverProfile, "name" | "email" | "phone" | "carrier" | "truck" | "trailer">;
export function sampleDriver(): DriverProfile {
  return { id: "preview-driver-1", name: "HaulDirect Test Driver", email: "driver@example.invalid",
    phone: "", carrier: "HaulDirect Test Fleet", truck: "HD-01 · Test truck", trailer: "Test trailer", available: true, active: true };
}
export function savePreviewDriver(profiles: DriverProfile[], input: DriverDetails, id?: string): DriverProfile[] {
  const fields = Object.fromEntries((["name","email","phone","carrier","truck","trailer"] as const).map(k => [k,input[k].trim().slice(0,160)])) as DriverDetails;
  fields.email = fields.email.toLowerCase();
  if (fields.name.length < 2) throw new Error("Enter a driver name.");
  if (fields.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) throw new Error("Enter a valid test email or leave it blank.");
  if (fields.email && profiles.some(p => p.id !== id && p.email === fields.email)) throw new Error("A driver already uses this test email.");
  const existing = id ? profiles.find(p => p.id === id) : undefined;
  if (id && !existing) throw new Error("Driver not found.");
  const driver: DriverProfile = { ...fields, id: existing?.id ?? "preview-driver-" + crypto.randomUUID(),
    active: existing?.active ?? true, available: existing?.available ?? true };
  return existing ? profiles.map(p => p.id === id ? driver : p) : [...profiles,driver];
}
export function previewRoster(snapshot: FleetSnapshot, profiles: DriverProfile[]): FleetSnapshot {
  return { ...snapshot, drivers: profiles.filter(p=>p.active).map(({id,name})=>({id,name})) };
}
export function previewDriverView(snapshot: FleetSnapshot, profiles: DriverProfile[], id: string): FleetSnapshot {
  if (id === OWNER_DRIVER) return previewRoster(snapshot,profiles);
  const driver=profiles.find(p=>p.id===id&&p.active);
  if(!driver) throw new Error("That driver is inactive or unavailable.");
  const loads=snapshot.loads.filter(l=>l.driverId===id).map(l=>({...l,contact:{name:"",email:"",phone:"",lang:"en" as const,autoSend:false},invoiceId:""}));
  const trucks=new Set(loads.map(l=>l.truckId));
  return {...snapshot,me:{role:"driver",driverId:id,name:driver.name},loads,
    units:snapshot.units.filter(u=>trucks.has(u.id)||u.driverId===id),
    drivers:[{id,name:driver.name}],kpis:null,invoices:[],leads:[],sending:{email:false,sms:false}};
}
export function assertPreviewAction(data: FleetSnapshot, profiles: DriverProfile[], actorId: string, body: Record<string,unknown>) {
  if(actorId===OWNER_DRIVER)return;
  const view=previewDriverView(data,profiles,actorId);
  if(body.action!=="advance"||!view.loads.some(l=>l.id===body.id))throw new Error("Drivers can only advance their own assigned shipments.");
}
export function previewMessage(data: FleetSnapshot, loadId: string, id: string, value: string): FleetMessage {
  const load=data.loads.find(l=>l.id===loadId);
  if(!load||!load.driverId||(data.me.role==="driver"&&load.driverId!==data.me.driverId))throw new Error("Shipment is not assigned to this driver.");
  return {id,text:normalizeMessage(value),sender:data.me.role,senderName:data.me.role==="driver"?data.me.name:load.driverId===OWNER_DRIVER?"Owner notes":"Dispatch (test)",createdAt:new Date().toISOString()};
}
