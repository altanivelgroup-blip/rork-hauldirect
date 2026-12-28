
import type { CarrierProfile, Channel, Invoice, InvoiceEvent, InvoiceEventType, Lead, Message, PublicCard, PublicInvoice, Sending } from "@/lib/billing";
import { normalizeCardAccent } from "@/lib/card-theme";
import { money } from "@/lib/fleet";
import { digitsOnly } from "@/lib/transport-request";
import { DispatchError } from "@/server/dispatch";
import { contactOf, signoffs, toLoad } from "@/server/fleet-load";
import { operatorEmails, serviceAccount } from "@/server/firebase";
import { deletePrefix, fsCreate, fsDelete, fsGet, fsList, putFile, str, num, withTx } from "@/server/store";
import type { FieldValue, FsDoc } from "@/server/store";

export const INVOICES = "fleetInvoices";
export const PROFILE = "fleetProfile";
export const LEADS = "fleetLeads";
const LOADS = "fleetLoads";
const UNITS = "fleetUnits";
const PROFILE_ID = "main";

type Account = NonNullable<ReturnType<typeof serviceAccount>>;

const ID = /^[A-Za-z0-9_-]{1,100}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function invalid(message: string): never {
  throw new DispatchError(message, "invalid", 422);
}
function missing(): never {
  throw new DispatchError("Not found.", "not_found", 404);
}
function field(body: Record<string, unknown>, key: string, max: number): string {
  const value = body[key];
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function contactFields(body: Record<string, unknown>): Record<string, FieldValue> {
  const contactEmail = field(body, "contactEmail", 120).toLowerCase();
  const contactPhone = field(body, "contactPhone", 24);
  if (contactEmail && !EMAIL.test(contactEmail)) invalid("Check the shipper's email address.");
  if (contactPhone && digitsOnly(contactPhone).length < 10) invalid("Enter a 10-digit mobile number.");
  const autoSend = body.autoSend === true || body.autoSend === "true";
  const ready = sending();
  if (autoSend && !ready.email && !ready.sms) invalid("Auto-send needs a connected email or text service.");
  return {
    contactName: field(body, "contactName", 80),
    contactEmail,
    contactPhone,
    contactLang: body.contactLang === "es" ? "es" : "en",
    autoSend,
  };
}

// ---------- Providers ----------

function secret(name: string): string {
  return process.env[name] ?? "";
}

export function sending(): Sending {
  return {
    email: Boolean(secret("RESEND_API_KEY") && secret("INVOICE_FROM_EMAIL")),
    sms: Boolean(secret("TWILIO_ACCOUNT_SID") && secret("TWILIO_AUTH_TOKEN") && secret("TWILIO_FROM_NUMBER")),
  };
}

async function deliver(channel: Channel, to: string, message: Message): Promise<void> {
  const response =
    channel === "email"
      ? await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { authorization: `Bearer ${secret("RESEND_API_KEY")}`, "content-type": "application/json" },
          body: JSON.stringify({ from: secret("INVOICE_FROM_EMAIL"), to: [to], subject: message.subject, text: message.body }),
        })
      : await fetch(`https://api.twilio.com/2010-04-01/Accounts/${secret("TWILIO_ACCOUNT_SID")}/Messages.json`, {
          method: "POST",
          headers: { authorization: `Basic ${btoa(`${secret("TWILIO_ACCOUNT_SID")}:${secret("TWILIO_AUTH_TOKEN")}`)}` },
          body: new URLSearchParams({
            From: secret("TWILIO_FROM_NUMBER"),
            To: `+1${digitsOnly(to).slice(-10)}`,
            Body: message.body,
          }),
        });
  if (!response.ok) {
    console.error("invoice send failed", channel, response.status, await response.text());
    throw new DispatchError("The message couldn't be sent. Check the address and try again.", "send_failed", 502);
  }
}

// ---------- Invoices ----------

function events(doc: FsDoc): InvoiceEvent[] {
  try {
    return JSON.parse(str(doc, "eventsJson") || "[]") as InvoiceEvent[];
  } catch (error) {
    console.error("bad eventsJson", doc.id, error);
    return [];
  }
}

function invoiceStatus(doc: FsDoc): Invoice["status"] {
  if (str(doc, "paidAt")) return "paid";
  return new Date().toISOString().slice(0, 10) > str(doc, "dueDate") ? "overdue" : "unpaid";
}

function compose(invoice: FsDoc, load: FsDoc, carrier: string, url: string, reminder: boolean): Message {
  const contact = contactOf(load);
  const es = contact.lang === "es";
  const number = str(invoice, "number");
  const amount = money(num(invoice, "amountCents"), 2);
  const due = str(invoice, "dueDate");
  const route = `${str(load, "originCity")}, ${str(load, "originState")} - ${str(load, "destCity")}, ${str(load, "destState")}`;
  const from = carrier || "HaulDirect";
  const hello = es ? `Hola${contact.name ? ` ${contact.name}` : ""}:` : `Hi${contact.name ? ` ${contact.name}` : ""},`;
  if (reminder) {
    const late = invoiceStatus(invoice) === "overdue";
    return es
      ? { subject: `Recordatorio de pago ${number} de ${from}`, body: `${hello} la factura ${number} por ${amount} (${route}) ${late ? "venció" : "vence"} el ${due}. Vea y pague aquí: ${url}` }
      : { subject: `Payment reminder ${number} from ${from}`, body: `${hello} invoice ${number} for ${amount} (${route}) ${late ? "was" : "is"} due ${due}. View and pay: ${url}` };
  }
  return es
    ? { subject: `Factura ${number} de ${from}`, body: `${hello} su vehículo fue entregado. Factura ${number} por ${amount} (${route}), vence el ${due}. Vea la factura y las fotos firmadas: ${url}` }
    : { subject: `Invoice ${number} from ${from}`, body: `${hello} your delivery is complete. Invoice ${number} for ${amount} (${route}), due ${due}. View the invoice and signed photos: ${url}` };
}

export function toInvoice(doc: FsDoc, load: FsDoc, carrier: string, origin: string): Invoice {
  const url = `${origin}/invoice/${doc.id}`;
  return {
    id: doc.id,
    number: str(doc, "number"),
    loadId: str(doc, "loadId"),
    amountCents: num(doc, "amountCents"),
    issuedAt: str(doc, "issuedAt"),
    dueDate: str(doc, "dueDate"),
    paidAt: str(doc, "paidAt"),
    status: invoiceStatus(doc),
    url,
    events: events(doc),
    message: compose(doc, load, carrier, url, false),
    reminder: compose(doc, load, carrier, url, true),
  };
}

// One invoice per delivered load, created once.
export async function ensureInvoice(account: Account, loadId: string): Promise<string> {
  if (!ID.test(loadId)) invalid("Unknown load.");
  return withTx(account, async (tx) => {
    const load = await tx.get(LOADS, loadId);
    if (!load) missing();
    if (str(load, "status") !== "delivered") invalid("Invoices are created once a load is delivered.");
    const existing = str(load, "invoiceId");
    if (existing) return existing;
    const id = crypto.randomUUID().replaceAll("-", "");
    const now = new Date();
    const at = now.toISOString();
    tx.create(INVOICES, id, {
      number: str(load, "reference").replace(/^FL-/, "INV-"),
      loadId,
      amountCents: num(load, "rateCents"),
      issuedAt: at,
      dueDate: new Date(now.getTime() + 15 * 86_400_000).toISOString().slice(0, 10),
      paidAt: "",
      eventsJson: JSON.stringify([{ type: "created", at, to: "" }]),
      testRun: str(load, "testRun"),
    });
    tx.patch(LOADS, loadId, { invoiceId: id }, load.updateTime);
    return id;
  });
}

async function addEvent(account: Account, id: string, type: InvoiceEventType, to: string, extra: Record<string, FieldValue> = {}) {
  await withTx(account, async (tx) => {
    const doc = await tx.get(INVOICES, id);
    if (!doc) missing();
    const next = [...events(doc), { type, at: new Date().toISOString(), to }].slice(-60);
    tx.patch(INVOICES, id, { ...extra, eventsJson: JSON.stringify(next) }, doc.updateTime);
  });
}

async function invoiceAndLoad(account: Account, id: string) {
  const invoice = ID.test(id) ? await fsGet(account, INVOICES, id) : null;
  const load = invoice ? await fsGet(account, LOADS, str(invoice, "loadId")) : null;
  if (!invoice || !load) missing();
  return { invoice, load };
}

// Sends through the provider, or records that the sender opened their own Mail / Messages.
export async function sendInvoice(account: Account, id: string, channel: Channel, origin: string, reminder: boolean, opened: boolean) {
  const { invoice, load } = await invoiceAndLoad(account, id);
  if (reminder && str(invoice, "paidAt")) invalid("That invoice is already paid.");
  const contact = contactOf(load);
  const to = channel === "email" ? contact.email : contact.phone;
  if (!to) invalid(channel === "email" ? "Add the shipper's email first." : "Add the shipper's mobile number first.");
  if (!opened) {
    if (!sending()[channel]) throw new DispatchError("That service isn't connected yet.", "not_connected", 409);
    const profile = await fsGet(account, PROFILE, PROFILE_ID);
    await deliver(channel, to, compose(invoice, load, str(profile, "companyName"), `${origin}/invoice/${id}`, reminder));
  }
  const kind = reminder ? (invoiceStatus(invoice) === "overdue" ? "overdue" : "reminder") : "sent";
  const prefix = opened ? (kind === "sent" ? "opened" : (`${kind}Opened` as const)) : kind;
  await addEvent(account, id, `${prefix}_${channel}`, to);
}

export async function autoSend(account: Account, loadId: string, origin: string) {
  const id = await ensureInvoice(account, loadId);
  const load = await fsGet(account, LOADS, loadId);
  if (!load) return;
  const contact = contactOf(load);
  if (!contact.autoSend) return;
  const ready = sending();
  for (const channel of ["email", "sms"] as const) {
    if (ready[channel] && (channel === "email" ? contact.email : contact.phone)) {
      await sendInvoice(account, id, channel, origin, false, false);
    }
  }
}

export async function markPaid(account: Account, id: string) {
  const { invoice } = await invoiceAndLoad(account, id);
  if (str(invoice, "paidAt")) return;
  await addEvent(account, id, "paid", "", { paidAt: new Date().toISOString() });
}

export async function publicInvoice(account: Account, id: string, origin: string): Promise<PublicInvoice> {
  const { invoice, load: doc } = await invoiceAndLoad(account, id);
  const load = toLoad(doc);
  const contact = load.contact;
  const file = (key: string) => (key ? `/api/public/invoice/${id}?key=${encodeURIComponent(key)}` : "");
  return {
    number: str(invoice, "number"),
    status: invoiceStatus(invoice),
    amountCents: num(invoice, "amountCents"),
    issuedAt: str(invoice, "issuedAt"),
    dueDate: str(invoice, "dueDate"),
    paidAt: str(invoice, "paidAt"),
    lang: contact.lang,
    billTo: { name: contact.name, email: contact.email, phone: contact.phone },
    carrier: await readProfile(account, origin),
    load: {
      reference: load.reference,
      origin: `${load.originCity}, ${load.originState}`,
      destination: `${load.destCity}, ${load.destState}`,
      pickupDate: load.pickupDate,
      deliveryDate: load.deliveryDate,
      cargo: [load.year, load.make, load.model].filter(Boolean).join(" ") || load.commodity,
      vin: load.vin,
      equipment: load.equipment,
    },
    signoffs: (["pickup", "delivery"] as const).map((phase) => ({
      phase,
      signerName: load[phase].signerName,
      signedAt: load[phase].signedAt,
      signatureUrl: file(load[phase].signatureKey),
      photoUrls: load[phase].photos.map((p) => file(p.key)),
    })),
  };
}

export async function publicInvoiceKey(account: Account, id: string, key: string): Promise<string | null> {
  const { load } = await invoiceAndLoad(account, id);
  const all = signoffs(load);
  return [all.pickup, all.delivery].flatMap((s) => [s.signatureKey, ...s.photos.map((p) => p.key)]).includes(key) && key ? key : null;
}

// Logged once per hour at most, so a refresh doesn't flood the timeline.
export async function markViewed(account: Account, id: string) {
  const { invoice } = await invoiceAndLoad(account, id);
  const last = events(invoice).filter((e) => e.type === "viewed").at(-1);
  if (last && Date.now() - Date.parse(last.at) < 3_600_000) return;
  await addEvent(account, id, "viewed", "");
}

// ---------- Carrier card ----------

function toProfile(doc: FsDoc, fleetSize: number, origin: string): CarrierProfile {
  const slug = str(doc, "slug");
  const logo = str(doc, "logoKey");
  return {
    companyName: str(doc, "companyName"),
    driverName: str(doc, "driverName"),
    phone: str(doc, "phone"),
    email: str(doc, "email"),
    usdot: str(doc, "usdot"),
    mc: str(doc, "mc"),
    insurance: str(doc, "insurance"),
    equipment: str(doc, "equipment"),
    paymentLink: str(doc, "paymentLink"),
    slug,
    url: `${origin}/c/${slug}`,
    logoUrl: logo ? `${origin}/api/public/card/${slug}?logo=1&v=${encodeURIComponent(logo.slice(-12))}` : "",
    fleetSize,
    cardAccent: normalizeCardAccent(str(doc, "cardAccent")),
  };
}

export async function readProfile(account: Account, origin: string): Promise<CarrierProfile | null> {
  const [doc, units] = await Promise.all([fsGet(account, PROFILE, PROFILE_ID), fsList(account, UNITS, 200)]);
  return doc ? toProfile(doc, units.filter((u) => str(u, "kind") !== "trailer").length, origin) : null;
}

export async function saveProfile(account: Account, body: Record<string, unknown>, testRun: string) {
  const companyName = field(body, "companyName", 80);
  if (companyName.length < 2) invalid("Enter your company name.");
  const paymentLink = field(body, "paymentLink", 300);
  if (paymentLink && !/^https:\/\/\S+$/.test(paymentLink)) invalid("A payment link starts with https://");
  const email = field(body, "email", 120).toLowerCase();
  if (email && !EMAIL.test(email)) invalid("Check the email address.");
  const fields: Record<string, FieldValue> = {
    companyName,
    driverName: field(body, "driverName", 80),
    phone: field(body, "phone", 24),
    email,
    usdot: digitsOnly(field(body, "usdot", 12)),
    mc: digitsOnly(field(body, "mc", 12)),
    insurance: field(body, "insurance", 120),
    equipment: field(body, "equipment", 200),
    paymentLink,
    // Older native clients omit this field; never reset their saved theme.
    ...(body.cardAccent === undefined ? {} : { cardAccent: normalizeCardAccent(body.cardAccent) }),
  };
  await withTx(account, async (tx) => {
    const doc = await tx.get(PROFILE, PROFILE_ID);
    // The slug is set once so printed and saved QR codes keep working after a rename.
    if (doc) tx.patch(PROFILE, PROFILE_ID, fields, doc.updateTime);
    else {
      const slug = companyName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "carrier";
      tx.create(PROFILE, PROFILE_ID, { ...fields, slug, logoKey: "", testRun });
    }
  });
}

export async function saveLogo(account: Account, file: File) {
  if (file.size > 1_500_000) invalid("That image is too large.");
  if (file.type !== "image/jpeg") invalid("Use a JPEG image.");
  const doc = await fsGet(account, PROFILE, PROFILE_ID);
  if (!doc) invalid("Save your card first, then add a logo.");
  const key = `fleet/profile/${crypto.randomUUID()}.jpg`;
  await putFile(key, await file.arrayBuffer(), file.type);
  await withTx(account, async (tx) => {
    const fresh = await tx.get(PROFILE, PROFILE_ID);
    if (!fresh) missing();
    tx.patch(PROFILE, PROFILE_ID, { logoKey: key }, fresh.updateTime);
  });
  await deletePrefix([str(doc, "logoKey")].filter(Boolean));
}

async function profileBySlug(account: Account, slug: string): Promise<FsDoc> {
  const doc = await fsGet(account, PROFILE, PROFILE_ID);
  if (!doc || str(doc, "slug") !== slug) missing();
  return doc;
}

export async function publicCard(account: Account, slug: string, origin: string): Promise<PublicCard> {
  const [doc, units] = await Promise.all([profileBySlug(account, slug), fsList(account, UNITS, 200)]);
  const list = units.map((u) => ({ kind: str(u, "kind") === "trailer" ? ("trailer" as const) : ("truck" as const), specs: str(u, "specs") }));
  return { ...toProfile(doc, list.filter((u) => u.kind === "truck").length, origin), units: list };
}

export async function logoKey(account: Account, slug: string): Promise<string> {
  return str(await profileBySlug(account, slug), "logoKey");
}

export async function vcard(account: Account, slug: string, origin: string): Promise<string> {
  const card = await publicCard(account, slug, origin);
  const esc = (value: string) => value.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
  const note = [card.usdot && `USDOT ${card.usdot}`, card.mc && `MC ${card.mc}`, card.equipment].filter(Boolean).join(" · ");
  return [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN:${esc(card.driverName || card.companyName)}`,
    `N:;${esc(card.driverName || card.companyName)};;;`,
    `ORG:${esc(card.companyName)}`,
    card.phone && `TEL;TYPE=CELL:${esc(card.phone)}`,
    card.email && `EMAIL:${esc(card.email)}`,
    `URL:${card.url}`,
    note && `NOTE:${esc(note)}`,
    "END:VCARD",
    "",
  ]
    .filter((line, i, all) => line || i === all.length - 1)
    .join("\r\n");
}

// ---------- Direct load requests ----------

export function toLead(doc: FsDoc): Lead {
  return {
    id: doc.id,
    pickup: str(doc, "pickup"),
    delivery: str(doc, "delivery"),
    cargo: str(doc, "cargo"),
    contactName: str(doc, "contactName"),
    phone: str(doc, "phone"),
    email: str(doc, "email"),
    lang: str(doc, "lang") === "es" ? "es" : "en",
    createdAt: str(doc, "createdAt"),
  };
}

export async function createLead(account: Account, slug: string, body: Record<string, unknown>) {
  await profileBySlug(account, slug);
  const pickup = field(body, "pickup", 120);
  const delivery = field(body, "delivery", 120);
  const cargo = field(body, "cargo", 200);
  const phone = field(body, "phone", 24);
  const email = field(body, "email", 120).toLowerCase();
  if (pickup.length < 3 || delivery.length < 3 || cargo.length < 2) invalid("Fill in pickup, delivery and cargo.");
  if (!email && !phone) invalid("Add a phone number or email.");
  if (email && !EMAIL.test(email)) invalid("Check the email address.");
  if (phone && digitsOnly(phone).length < 10) invalid("Enter a 10-digit phone number.");
  const hourAgo = Date.now() - 3_600_000;
  const recent = (await fsList(account, LEADS, 500)).filter((d) => Date.parse(str(d, "createdAt")) > hourAgo);
  if (recent.length >= 30) throw new DispatchError("Too many requests right now. Please call instead.", "rate_limited", 429);
  const testRun = body.testRun === "dispatch-preview" && field(body, "contactName", 80).startsWith("TEST") ? "dispatch-preview" : "";
  const fields: Record<string, FieldValue> = {
    pickup,
    delivery,
    cargo,
    phone,
    email,
    contactName: field(body, "contactName", 80),
    lang: body.lang === "es" ? "es" : "en",
    status: "pending",
    emailed: false,
    testRun,
    createdAt: new Date().toISOString(),
  };
  const doc = await fsCreate(account, LEADS, fields);
  if (!testRun) await notifyOwner(account, doc.id, fields);
}

async function notifyOwner(account: Account, id: string, lead: Record<string, FieldValue>) {
  try {
    const recipients = [...operatorEmails()];
    if (!recipients.length || !sending().email) return;
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${secret("RESEND_API_KEY")}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: secret("INVOICE_FROM_EMAIL"),
        to: recipients,
        subject: "HaulDirect: Direct load request",
        text: (["contactName", "phone", "email", "pickup", "delivery", "cargo"] as const)
          .map((key) => `${key}: ${String(lead[key] ?? "")}`).join("\n"),
      }),
    });
    if (!response.ok) throw new Error(`email ${response.status}`);
    await withTx(account, async (tx) => {
      const doc = await tx.get(LEADS, id);
      if (doc) tx.patch(LEADS, id, { emailed: true }, doc.updateTime);
    });
  } catch (error) {
    console.error("lead email failed", error);
  }
}

export async function setLeadStatus(account: Account, id: string, status: "booked" | "dismissed") {
  if (!ID.test(id)) invalid("Unknown request.");
  await withTx(account, async (tx) => {
    const doc = await tx.get(LEADS, id);
    if (!doc) missing();
    tx.patch(LEADS, id, { status }, doc.updateTime);
  });
}

export async function deleteTestBilling(account: Account, id: string) {
  for (const collection of [INVOICES, LEADS, PROFILE]) {
    const doc = await fsGet(account, collection, id);
    if (!doc) continue;
    if (str(doc, "testRun") !== "dispatch-preview") throw new DispatchError("Only test records can be deleted.", "forbidden", 403);
    if (collection === PROFILE) await deletePrefix([str(doc, "logoKey")].filter(Boolean));
    await fsDelete(account, collection, id);
  }
}
