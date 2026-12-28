import type { PublicInvoice } from "@/lib/billing";
import { money } from "@/lib/fleet";
import { translate } from "@/lib/fleet-i18n";
import type { Lang } from "@/lib/fleet-i18n";

// Builds the invoice PDF in the browser, with the signed photos included.
export async function downloadInvoicePdf(invoice: PublicInvoice, lang: Lang): Promise<void> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([612, 792]);
  let y = 750;
  const room = (height: number) => {
    if (y - height < 40) {
      page = pdf.addPage([612, 792]);
      y = 750;
    }
  };
  const line = (value: string, size = 11, font = regular) => {
    room(size + 8);
    // The built-in PDF fonts only cover Latin text.
    page.drawText(value.replace(/[^\x20-\x7E\xA0-\xFF]/g, "-"), { x: 48, y, size, font, color: rgb(0.06, 0.07, 0.1) });
    y -= size + 7;
  };

  const carrier = invoice.carrier;
  line(carrier?.companyName ?? "HaulDirect", 22, bold);
  if (carrier) line([carrier.usdot && `USDOT ${carrier.usdot}`, carrier.mc && `MC ${carrier.mc}`, carrier.phone, carrier.email].filter(Boolean).join("  |  "));
  y -= 10;
  line(`${t("invoice")} ${invoice.number}  (${t(invoice.status)})`, 16, bold);
  line(`${t("issued")}: ${invoice.issuedAt.slice(0, 10)}   ${t("due")}: ${invoice.dueDate}`);
  line(`${t("billTo")}: ${[invoice.billTo.name, invoice.billTo.email, invoice.billTo.phone].filter(Boolean).join(", ") || "-"}`);
  y -= 10;
  const load = invoice.load;
  line(`${load.origin} > ${load.destination}`, 13, bold);
  line(`${t("pickup")}: ${load.pickupDate}   ${t("delivery")}: ${load.deliveryDate}`);
  line([load.cargo, load.vin && `VIN ${load.vin}`, load.reference].filter(Boolean).join("  |  "));
  y -= 10;
  line(`${t("amount")}: ${money(invoice.amountCents, 2)}`, 20, bold);

  for (const signoff of invoice.signoffs) {
    if (!signoff.signedAt && signoff.photoUrls.length === 0) continue;
    y -= 10;
    room(190);
    line(t(signoff.phase === "pickup" ? "pickupProof" : "deliveryProof"), 13, bold);
    if (signoff.signedAt) line(`${t("signedBy")} ${signoff.signerName}, ${new Date(signoff.signedAt).toLocaleString()}`);
    const urls = [...signoff.photoUrls, ...(signoff.signatureUrl ? [signoff.signatureUrl] : [])];
    let x = 48;
    room(130);
    for (const url of urls) {
      const response = await fetch(url);
      if (!response.ok) throw new Error("photo");
      const bytes = await response.arrayBuffer();
      const image = response.headers.get("content-type") === "image/png" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      const box = image.scaleToFit(160, 120);
      if (x + box.width > 564) {
        x = 48;
        y -= 130;
        room(130);
      }
      page.drawImage(image, { x, y: y - box.height, width: box.width, height: box.height });
      x += box.width + 10;
    }
    if (urls.length) y -= 130;
  }

  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" }));
  link.download = `${invoice.number}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
