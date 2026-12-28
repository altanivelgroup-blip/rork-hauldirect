import type { Lang } from "@/lib/fleet-i18n";
import type { FleetLoad, FleetSnapshot } from "@/lib/fleet";
import type { ContactValues } from "@/components/hd/fleet/billing";

export type TransportDraft = { values: Record<string, string>; contact: ContactValues; updatedAt: string };

export function draftKey(uid: string) {
  return `hd.transport-draft.v1.${uid}`;
}

export function loadDraft(uid: string): TransportDraft | null {
  try {
    const raw = sessionStorage.getItem(draftKey(uid));
    if (!raw) return null;
    const item = JSON.parse(raw) as TransportDraft;
    if (!item.values || !item.contact || typeof item.updatedAt !== "string") return null;
    return item;
  } catch {
    return null;
  }
}

export function writeDraft(uid: string, draft: TransportDraft | null): boolean {
  try {
    if (draft) sessionStorage.setItem(draftKey(uid), JSON.stringify(draft));
    else sessionStorage.removeItem(draftKey(uid));
    return true;
  } catch {
    return false;
  }
}

export function vehicleLabel(load: FleetLoad) {
  return [load.year, load.make, load.model].filter(Boolean).join(" ") || load.commodity || load.reference;
}

export type DirectoryContact = {
  id: string;
  name: string;
  email: string;
  phone: string;
  loads: FleetLoad[];
  requests: number;
};

// Preserve the source records. Only group by a shared exact contact identifier,
// never an assumed company name or a partial phone number.
export function directoryOf(data: FleetSnapshot): DirectoryContact[] {
  if (data.me.role !== "owner") return [];
  const contacts = new Map<string, DirectoryContact>();
  function include(name: string, email: string, phone: string, source: string, load?: FleetLoad) {
    if (!name.trim() && !email.trim() && !phone.trim()) return;
    const canonicalPhone = phone.replace(/[^0-9]/g, "").replace(/^1(?=\d{10}$)/, "");
    const id = email.trim() ? `email:${email.trim().toLowerCase()}` : canonicalPhone ? `phone:${canonicalPhone}` : source;
    const entry = contacts.get(id) ?? { id, name, email, phone, loads: [], requests: 0 };
    if (!entry.name) entry.name = name;
    if (!entry.email) entry.email = email;
    if (!entry.phone) entry.phone = phone;
    if (load) entry.loads.push(load);
    else entry.requests++;
    contacts.set(id, entry);
  }
  data.loads.forEach((load) => include(load.contact.name, load.contact.email, load.contact.phone, `load:${load.id}`, load));
  data.leads.forEach((lead) => include(lead.contactName, lead.email, lead.phone, `lead:${lead.id}`));
  return [...contacts.values()].sort((a, b) => (a.name || a.email || a.phone).localeCompare(b.name || b.email || b.phone));
}

export const workspaceLabel = (lang: Lang, en: string, es: string) => lang === "es" ? es : en;
