import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { Card, GoldButton, Wordmark } from "@/components/hd/brand";
import { BusinessCard, shareLink } from "@/components/hd/business-card";
import { Field, TextInput } from "@/components/hd/fields";
import { LanguageToggle } from "@/components/hd/fleet/dashboard";
import type { PublicCard } from "@/lib/billing";
import { cardGradient, cardTheme } from "@/lib/card-theme";
import { translate } from "@/lib/fleet-i18n";
import type { Lang, StringKey } from "@/lib/fleet-i18n";

export const Route = createFileRoute("/c/$slug")({
  head: () => ({ meta: [{ title: "Carrier card · HaulDirect" }] }),
  component: CardPage,
});

function CardPage() {
  const { slug } = Route.useParams();
  const [lang, setLang] = useState<Lang>("en");
  const [values, setValues] = useState<Record<string, string>>({});
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState("");
  const [shareNote, setShareNote] = useState("");
  const query = useQuery({
    queryKey: ["card", slug],
    queryFn: async () => {
      const response = await fetch(`/api/public/card/${encodeURIComponent(slug)}`);
      if (!response.ok) throw new Error(String(response.status));
      return (await response.json()) as PublicCard;
    },
    retry: 1,
  });
  useEffect(() => {
    if (navigator.language.startsWith("es")) setLang("es");
  }, []);
  const t = (key: StringKey) => translate(lang, key);
  const card = query.data;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setState("busy");
    setError("");
    try {
      const response = await fetch(`/api/public/card/${encodeURIComponent(slug)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...values, lang }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? t("retry"));
      setState("sent");
    } catch (e) {
      setError(e instanceof Error ? e.message : t("retry"));
      setState("idle");
    }
  }

  const input = (key: string, label: string, type = "text") => (
    <Field id={key} label={label}>
      <TextInput id={key} type={type} value={values[key] ?? ""} onChange={(e) => setValues({ ...values, [key]: e.target.value })} />
    </Field>
  );

  if (!card) {
    return (
      <main className="grid min-h-dvh place-items-center bg-[#0A0C10] px-5 text-[#F4F1EA]">
        {query.isError ? <p>{t("notFound")}</p> : <Loader2 aria-label={t("loading")} className="size-7 animate-spin text-[#C9A24B]" />}
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-[#0A0C10] px-4 py-6 text-[#F4F1EA]">
      <div className="mx-auto flex max-w-[480px] flex-col gap-4">
        <div className="flex items-center justify-between">
          <Wordmark size="sm" />
          <LanguageToggle lang={lang} onChange={setLang} />
        </div>
        <BusinessCard card={card} lang={lang} />
        <a href={`/api/public/card/${card.slug}?vcf=1`} style={{ background: cardGradient(card.cardAccent) }} className="rounded-full py-4 text-center font-semibold text-[#0A0C10]">
          {t("saveToContacts")}
        </a>
        <button type="button" className="min-h-11 rounded-full border text-[14px] font-semibold" style={{ borderColor: cardTheme(card.cardAccent).base, color: cardTheme(card.cardAccent).light }}
          onClick={() => {
            setShareNote("");
            void shareLink(card.url, card.companyName).then((result) => {
              if (result === "copied") setShareNote(t("copied"));
            }).catch((error: unknown) => {
              if (!(error instanceof Error && error.name === "AbortError")) setShareNote(t("retry"));
            });
          }}>
          {t("shareCard")}
        </button>
        {shareNote && <p role="status" className="text-center text-[13px]">{shareNote}</p>}
        <Card>
          <h2 className="text-[19px] font-bold">{lang === "es" ? "Solicitar transporte o cotización" : "Ship a vehicle · Request a quote"}</h2>
          <p className="mt-1 text-[13px] text-[#F4F1EA]/60">{lang === "es" ? "El transportista se comunicará contigo para confirmar la recogida." : "The carrier will contact you to confirm pricing and pickup."}</p>
          {state === "sent" ? (
            <p role="status" className="mt-3 font-semibold text-[#34C759]">
              {t("requestSent")}
            </p>
          ) : (
            <form onSubmit={submit} className="mt-3 flex flex-col gap-3" noValidate>
              {input("pickup", t("pickupLocation"))}
              {input("delivery", t("deliveryLocation"))}
              {input("cargo", t("cargoDetails"))}
              {input("contactName", t("yourName"))}
              <p className="text-[13px] text-[#F4F1EA]/55">{t("contactHint")}</p>
              {input("phone", t("phone"), "tel")}
              {input("email", t("shipperEmail"), "email")}
              <input
                aria-hidden="true"
                tabIndex={-1}
                autoComplete="off"
                className="absolute -left-[9999px]"
                value={values.website ?? ""}
                onChange={(e) => setValues({ ...values, website: e.target.value })}
              />
              {error && <p role="alert" className="text-[14px] text-[#E5484D]">{error}</p>}
              <GoldButton type="submit" loading={state === "busy"} style={{ background: cardGradient(card.cardAccent) }}>
                {t("submitRequest")}
              </GoldButton>
            </form>
          )}
        </Card>
      </div>
    </main>
  );
}
