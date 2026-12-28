import type { CardAccent } from "@/lib/card-theme";

// Invoices, the carrier's digital business card and direct load requests. The iOS app decodes the same JSON.

export type Contact = { name: string; email: string; phone: string; lang: "en" | "es"; autoSend: boolean };

export type Channel = "email" | "sms";

// sent_* = delivered by the connected provider. opened_* = the sender's own Mail / Messages was opened.
export type InvoiceEventType =
  | "created"
  | "viewed"
  | "paid"
  | `${"sent" | "opened" | "reminder" | "reminderOpened" | "overdue" | "overdueOpened"}_${Channel}`;

export type InvoiceEvent = { type: InvoiceEventType; at: string; to: string };

export type Message = { subject: string; body: string };

export type Invoice = {
  id: string;
  number: string;
  loadId: string;
  amountCents: number;
  issuedAt: string;
  dueDate: string;
  paidAt: string;
  status: "unpaid" | "overdue" | "paid";
  url: string;
  events: InvoiceEvent[];
  message: Message;
  reminder: Message;
};

export type CarrierProfile = {
  companyName: string;
  driverName: string;
  phone: string;
  email: string;
  usdot: string;
  mc: string;
  insurance: string;
  equipment: string;
  paymentLink: string;
  slug: string;
  url: string;
  logoUrl: string;
  fleetSize: number;
  cardAccent?: CardAccent;
};

// The signed-in wallet needs only the public-facing card fields, never payment configuration.
export type WalletCard = Omit<CarrierProfile, "paymentLink">;
export type CardWallet = { role: "owner" | "driver"; name: string; card: WalletCard | null };

export type Lead = {
  id: string;
  pickup: string;
  delivery: string;
  cargo: string;
  contactName: string;
  phone: string;
  email: string;
  lang: "en" | "es";
  createdAt: string;
};

export type Sending = { email: boolean; sms: boolean };

export type PublicInvoice = {
  number: string;
  status: Invoice["status"];
  amountCents: number;
  issuedAt: string;
  dueDate: string;
  paidAt: string;
  lang: "en" | "es";
  billTo: { name: string; email: string; phone: string };
  carrier: CarrierProfile | null;
  load: {
    reference: string;
    origin: string;
    destination: string;
    pickupDate: string;
    deliveryDate: string;
    cargo: string;
    vin: string;
    equipment: string;
  };
  signoffs: { phase: "pickup" | "delivery"; signerName: string; signedAt: string; signatureUrl: string; photoUrls: string[] }[];
};

export type PublicCard = CarrierProfile & { units: { kind: "truck" | "trailer"; specs: string }[] };
