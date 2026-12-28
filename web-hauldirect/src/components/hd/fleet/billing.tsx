import type { User } from "firebase/auth";
import { useState } from "react";
import type { FormEvent } from "react";

import { Badge, GoldButton } from "@/components/hd/brand";
import { BusinessCard, saveQr, shareLink } from "@/components/hd/business-card";
import { Field, SelectInput, TextInput } from "@/components/hd/fields";
import type { Act, T } from "@/components/hd/fleet/forms";
import { operatorFetch } from "@/components/hd/operator-shell";
import { CARD_THEMES, cardGradient, normalizeCardAccent } from "@/lib/card-theme";
import type { Channel, Contact, Invoice } from "@/lib/billing";
import { money } from "@/lib/fleet";
import type { FleetLoad, FleetSnapshot } from "@/lib/fleet";
import type { Lang } from "@/lib/fleet-i18n";

export const outline = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-[#C9A24B]/40 px-4 text-[14px] font-semibold text-[#E8C979] active:scale-95 disabled:opacity-50";

export function InvoiceBadge({ invoice, t }: { invoice: Invoice; t: T }) {
  return <Badge tone={invoice.status === "paid" ? "success" : invoice.status === "overdue" ? "danger" : "gold"}>{t(invoice.status)}</Badge>;
}

export type ContactValues = { contactName: string; contactEmail: string; contactPhone: string; contactLang: string; autoSend: boolean };

export const contactValues = (c?: Contact): ContactValues => ({
  contactName: c?.name ?? "",
  contactEmail: c?.email ?? "",
  contactPhone: c?.phone ?? "",
  contactLang: c?.lang ?? "en",
  autoSend: c?.autoSend ?? false,
});

export function ContactFields({ value, onChange, connected, t }: { value: ContactValues; onChange: (v: ContactValues) => void; connected: boolean; t: T }) {
  const [explain, setExplain] = useState(false);
  const input = (key: "contactName" | "contactEmail" | "contactPhone", label: string, type: string) => (
    <Field id={key} label={label}>
      <TextInput id={key} type={type} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
    </Field>
  );
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-[15px] font-semibold text-[#E8C979]">{t("shipper")}</legend>
      {input("contactName", t("shipperName"), "text")}
      {input("contactEmail", t("shipperEmail"), "email")}
      {input("contactPhone", t("shipperPhone"), "tel")}
      <Field id="contactLang" label={t("shipperLang")}>
        <SelectInput id="contactLang" value={value.contactLang} onChange={(e) => onChange({ ...value, contactLang: e.target.value })}>
          <option value="en">English</option>
          <option value="es">Español</option>
        </SelectInput>
      </Field>
      <label className="flex items-center justify-between gap-3 text-[15px] font-semibold">
        <span>
          {t("autoSend")}
          {!connected && <span className="ml-2 text-[12px] text-[#F4F1EA]/55">{t("notConnected")}</span>}
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={value.autoSend}
          className="size-5 accent-[#C9A24B]"
          onChange={(e) => (connected ? onChange({ ...value, autoSend: e.target.checked }) : setExplain(true))}
        />
      </label>
      {explain && <p role="status" className="text-[13px] text-[#F4F1EA]/65">{t("autoSendOff")}</p>}
    </fieldset>
  );
}

export function InvoicePanel({ load, data, t, lang, act }: { load: FleetLoad; data: FleetSnapshot; t: T; lang: Lang; act: Act }) {
  const invoice = data.invoices.find((i) => i.id === load.invoiceId);
  const [contact, setContact] = useState(() => contactValues(load.contact));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const connected = data.sending.email || data.sending.sms;

  const saveContact = () => act({ action: "saveContact", id: load.id, ...contact });

  async function send(channel: Channel, reminder: boolean) {
    if (!invoice) return;
    const to = channel === "email" ? contact.contactEmail.trim() : contact.contactPhone.replace(/[^\d+]/g, "");
    setBusy(true);
    setNote("");
    // Open the composer inside the tap, before any await, or the browser blocks it.
    if (!data.sending[channel] && to) {
      const message = reminder ? invoice.reminder : invoice.message;
      window.location.href =
        channel === "email"
          ? `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(message.subject)}&body=${encodeURIComponent(message.body)}`
          : `sms:${to}?&body=${encodeURIComponent(message.body)}`;
    }
    if (await saveContact()) await act({ action: "sendInvoice", id: invoice.id, channel, reminder, opened: !data.sending[channel] });
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[14px] text-[#F4F1EA]/60">
        {load.reference} · {load.originCity}, {load.originState} → {load.destCity}, {load.destState}
      </p>
      {invoice ? (
        <div className="flex items-center justify-between gap-3 rounded-[18px] border border-[#C9A24B]/40 bg-[#141A24] p-4">
          <div>
            <p className="font-mono text-[13px] text-[#C7CCD3]">{invoice.number}</p>
            <p className="text-[28px] font-bold tabular-nums">{money(invoice.amountCents, 2)}</p>
            <p className="text-[13px] text-[#F4F1EA]/55">
              {t("due")} {invoice.dueDate}
            </p>
          </div>
          <InvoiceBadge invoice={invoice} t={t} />
        </div>
      ) : load.status === "delivered" ? (
        <GoldButton type="button" onClick={() => void act({ action: "createInvoice", id: load.id })}>
          {t("createInvoice")}
        </GoldButton>
      ) : null}

      <ContactFields value={contact} onChange={setContact} connected={connected} t={t} />
      <button type="button" className={outline} onClick={() => void saveContact().then((ok) => ok && setNote(t("saved")))}>
        {t("saveContact")}
      </button>

      {invoice && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <GoldButton type="button" disabled={busy} onClick={() => void send("email", false)}>
              {t("sendEmail")}
            </GoldButton>
            <GoldButton type="button" disabled={busy} onClick={() => void send("sms", false)}>
              {t("sendSms")}
            </GoldButton>
          </div>
          {!connected && <p className="text-[13px] text-[#F4F1EA]/55">{t("autoSendOff")}</p>}
          {invoice.status !== "paid" && (
            <div className="rounded-[18px] border border-[#C9A24B]/25 p-3">
              <p className="mb-2 text-[14px] font-semibold">{t("reminder")}</p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" disabled={busy} className={outline} onClick={() => void send("email", true)}>
                  {t("sendEmail")}
                </button>
                <button type="button" disabled={busy} className={outline} onClick={() => void send("sms", true)}>
                  {t("sendSms")}
                </button>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <a className={outline} href={`${invoice.url}?preview=1`} target="_blank" rel="noreferrer">
              {t("viewInvoice")}
            </a>
            <button type="button" className={outline} onClick={() => void navigator.clipboard.writeText(invoice.url).then(() => setNote(t("copied")))}>
              {t("copyLink")}
            </button>
          </div>
          {invoice.status !== "paid" && (
            <button type="button" className={outline} onClick={() => void act({ action: "markPaid", id: invoice.id })}>
              {t("markPaid")}
            </button>
          )}
          <div>
            <h3 className="text-[15px] font-semibold">{t("timeline")}</h3>
            <ol className="mt-2 border-l border-[#C9A24B]/40 pl-4">
              {[...invoice.events].reverse().map((e, i) => (
                <li key={i} className="py-1.5 text-[14px]">
                  <p className="font-semibold">{t(`ev_${e.type}`)}</p>
                  <p className="text-[12px] text-[#F4F1EA]/55">
                    {new Date(e.at).toLocaleString(lang === "es" ? "es-US" : "en-US")}
                    {e.to && ` · ${e.to}`}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
      {note && <p role="status" className="text-[14px] font-semibold text-[#34C759]">{note}</p>}
    </div>
  );
}

async function squareJpeg(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.fillStyle = "#FFFFFF";
  context.fillRect(0, 0, 512, 512);
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 512, 512);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("image"))), "image/jpeg", 0.85));
}

const PROFILE_FIELDS = [
  ["companyName", "company"],
  ["driverName", "driverName"],
  ["phone", "phone"],
  ["email", "shipperEmail"],
  ["usdot", null],
  ["mc", null],
  ["insurance", "insurance"],
  ["equipment", "equipmentSpecs"],
  ["paymentLink", "paymentLink"],
] as const;

export function CardPanel({ data, user, t, lang, act, onSnapshot }: { data: FleetSnapshot; user: User; t: T; lang: Lang; act: Act; onSnapshot: (s: FleetSnapshot) => void }) {
  const card = data.profile;
  const owner = data.me.role === "owner";
  const [editing, setEditing] = useState(!card);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(PROFILE_FIELDS.map(([key]) => [key, card?.[key] ?? ""])));
  const [accent, setAccent] = useState(() => normalizeCardAccent(card?.cardAccent));
  const [note, setNote] = useState("");

  async function save(event: FormEvent) {
    event.preventDefault();
    if (await act({ action: "saveProfile", ...values, cardAccent: accent })) setEditing(false);
  }

  async function logo(file: File) {
    try {
      const form = new FormData();
      form.set("file", await squareJpeg(file), "logo.jpg");
      onSnapshot(await operatorFetch<FleetSnapshot>(user, "/api/fleet/logo", { method: "POST", body: form }));
    } catch (error) {
      setNote(error instanceof Error ? error.message : t("retry"));
    }
  }

  const quietly = (work: Promise<unknown>) =>
    void work.catch((error: unknown) => {
      // Closing the share sheet rejects with AbortError.
      if (!(error instanceof Error && error.name === "AbortError")) setNote(t("retry"));
    });

  return (
    <div className="flex flex-col gap-3">
      {card && <BusinessCard card={editing && owner ? { ...card, cardAccent: accent } : card} lang={lang} />}
      {card && (
        <>
          <GoldButton type="button" onClick={() => quietly(saveQr(card.url, card.slug))}>
            {t("saveQr")}
          </GoldButton>
          <a className={outline} href={`/api/public/card/${card.slug}?vcf=1`}>
            {t("saveContactFile")}
          </a>
          <button type="button" className={outline} onClick={() => quietly(shareLink(card.url, card.companyName).then((r) => r === "copied" && setNote(t("copied"))))}>
            {t("shareCard")}
          </button>
          <a className="text-center text-[13px] text-[#C7CCD3] underline" href={card.url} target="_blank" rel="noreferrer">
            {card.url}
          </a>
        </>
      )}
      {!card && !owner && <p className="text-[14px] text-[#F4F1EA]/60">{t("noCard")}</p>}
      {owner && card && !editing && (
        <button type="button" className={outline} onClick={() => setEditing(true)}>
          {t("editCard")}
        </button>
      )}
      {owner && editing && (
        <form onSubmit={save} className="flex flex-col gap-3" noValidate>
          {PROFILE_FIELDS.map(([key, label]) => (
            <Field key={key} id={`card-${key}`} label={label ? t(label) : key.toUpperCase()}>
              <TextInput id={`card-${key}`} value={values[key]} onChange={(e) => setValues({ ...values, [key]: e.target.value })} />
            </Field>
          ))}
          <fieldset className="rounded-[16px] border border-white/10 p-3">
            <legend className="px-1 text-[13px] font-semibold">{lang === "es" ? "Color de la tarjeta" : "Card accent color"}</legend>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(CARD_THEMES).map(([key, theme]) => (
                <label key={key} className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border px-2 text-[12px] font-medium" style={{ borderColor: accent === key ? theme.base : "#ffffff18" }}>
                  <input type="radio" name="cardAccent" value={key} checked={accent === key} onChange={() => setAccent(normalizeCardAccent(key))} className="size-4 shrink-0" style={{ accentColor: theme.base }} />
                  <span className="size-5 shrink-0 rounded-full" style={{ background: cardGradient(key) }} />
                  {theme[lang]}
                </label>
              ))}
            </div>
          </fieldset>
          <GoldButton type="submit" style={{ background: cardGradient(accent) }}>{t("saveCard")}</GoldButton>
        </form>
      )}
      {owner && card && (
        <label className={`${outline} cursor-pointer`}>
          {t("addLogo")}
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => e.target.files?.[0] && void logo(e.target.files[0])} />
        </label>
      )}
      {note && <p role="status" className="text-[14px] font-semibold">{note}</p>}
    </div>
  );
}
