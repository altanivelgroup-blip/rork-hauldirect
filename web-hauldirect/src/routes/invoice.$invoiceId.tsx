import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Download, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge, Card, GoldButton, Wordmark } from "@/components/hd/brand";
import { LanguageToggle } from "@/components/hd/fleet/dashboard";
import type { PublicInvoice } from "@/lib/billing";
import { money } from "@/lib/fleet";
import { translate } from "@/lib/fleet-i18n";
import type { Lang, StringKey } from "@/lib/fleet-i18n";
import { downloadInvoicePdf } from "@/lib/invoice-pdf";

export const Route = createFileRoute("/invoice/$invoiceId")({
  head: () => ({ meta: [{ title: "Invoice · HaulDirect" }, { name: "robots", content: "noindex" }, { name: "referrer", content: "no-referrer" }] }),
  component: InvoicePage,
});

function InvoicePage() {
  const { invoiceId } = Route.useParams();
  const [chosen, setLang] = useState<Lang | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const query = useQuery({
    queryKey: ["invoice", invoiceId],
    queryFn: async () => {
      const response = await fetch(`/api/public/invoice/${invoiceId}`);
      if (!response.ok) throw new Error(String(response.status));
      return (await response.json()) as PublicInvoice;
    },
    retry: 1,
  });
  const invoice = query.data;
  const lang = chosen ?? invoice?.lang ?? "en";
  const t = (key: StringKey) => translate(lang, key);

  const loaded = Boolean(invoice);
  useEffect(() => {
    // Logged from the browser, so link-preview crawlers don't count as the shipper.
    if (loaded && !new URLSearchParams(window.location.search).has("preview")) {
      void fetch(`/api/public/invoice/${invoiceId}`, { method: "POST" }).catch((error: unknown) => console.warn("view log failed", error));
    }
  }, [loaded, invoiceId]);

  if (!invoice) {
    return (
      <main className="grid min-h-dvh place-items-center bg-[#0A0C10] px-5 text-[#F4F1EA]">
        {query.isError ? <p>{t("notFound")}</p> : <Loader2 aria-label={t("loading")} className="size-7 animate-spin text-[#C9A24B]" />}
      </main>
    );
  }
  const { load, carrier } = invoice;

  return (
    <main className="min-h-dvh bg-[#0A0C10] px-4 py-6 text-[#F4F1EA]">
      <div className="mx-auto flex max-w-[640px] flex-col gap-4">
        <div className="flex items-center justify-between">
          <Wordmark size="sm" />
          <LanguageToggle lang={lang} onChange={setLang} />
        </div>
        <Card>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] text-[#C7CCD3]">{carrier?.companyName}</p>
              <h1 className="text-[24px] font-bold">
                {t("invoice")} {invoice.number}
              </h1>
            </div>
            <Badge tone={invoice.status === "paid" ? "success" : invoice.status === "overdue" ? "danger" : "gold"}>{t(invoice.status)}</Badge>
          </div>
          <p className="text-gold mt-3 text-[40px] font-black tabular-nums">{money(invoice.amountCents, 2)}</p>
          <p className="text-[14px] text-[#F4F1EA]/60">
            {t("issued")} {invoice.issuedAt.slice(0, 10)} · {t("due")} {invoice.dueDate}
          </p>
          <p className="mt-3 text-[14px]">
            <span className="text-[#F4F1EA]/55">{t("billTo")}: </span>
            {[invoice.billTo.name, invoice.billTo.email, invoice.billTo.phone].filter(Boolean).join(" · ") || "—"}
          </p>
        </Card>
        <Card>
          <table className="w-full text-[15px]">
            <tbody>
              <tr>
                <td className="py-1 align-top">
                  <p className="font-semibold">
                    {load.origin} → {load.destination}
                  </p>
                  <p className="text-[13px] text-[#F4F1EA]/60">
                    {[load.cargo, load.vin && `VIN ${load.vin}`].filter(Boolean).join(" · ")}
                  </p>
                  <p className="text-[13px] text-[#F4F1EA]/60">
                    {load.pickupDate} → {load.deliveryDate} · {load.reference}
                  </p>
                </td>
                <td className="py-1 text-right align-top font-semibold tabular-nums">{money(invoice.amountCents, 2)}</td>
              </tr>
            </tbody>
          </table>
        </Card>
        {invoice.signoffs
          .filter((s) => s.signedAt || s.photoUrls.length > 0)
          .map((s) => (
            <Card key={s.phase}>
              <h2 className="text-[17px] font-semibold">{t(s.phase === "pickup" ? "pickupProof" : "deliveryProof")}</h2>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {s.photoUrls.map((url, i) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer">
                    <img src={url} alt={`${t(s.phase)} ${i + 1}`} className="aspect-square w-full rounded-[12px] object-cover" />
                  </a>
                ))}
              </div>
              {s.signedAt && (
                <>
                  <p className="mt-3 text-[13px] font-semibold text-[#34C759]">
                    {t("signedBy")} {s.signerName} · {new Date(s.signedAt).toLocaleString()}
                  </p>
                  <img src={s.signatureUrl} alt={t("signature")} className="mt-2 h-20 w-60 rounded-[10px] bg-[#F4F1EA] object-contain" />
                </>
              )}
            </Card>
          ))}
        {carrier?.paymentLink && invoice.status !== "paid" && (
          <a href={carrier.paymentLink} rel="noreferrer" className="bg-gold rounded-full py-4 text-center font-semibold text-[#0A0C10]">
            {t("payNow")}
          </a>
        )}
        <GoldButton
          type="button"
          loading={busy}
          onClick={() => {
            setBusy(true);
            setFailed(false);
            downloadInvoicePdf(invoice, lang)
              .catch((error: unknown) => {
                console.error("pdf failed", error);
                setFailed(true);
              })
              .finally(() => setBusy(false));
          }}
        >
          <Download className="size-5" /> {t("downloadPdf")}
        </GoldButton>
        {failed && <p role="alert" className="text-center text-[14px] text-[#E5484D]">{t("retry")}</p>}
        {carrier && (
          <p className="text-center text-[13px] text-[#F4F1EA]/55">{[carrier.companyName, carrier.phone, carrier.email].filter(Boolean).join(" · ")}</p>
        )}
      </div>
    </main>
  );
}
