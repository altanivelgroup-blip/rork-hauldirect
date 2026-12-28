import { encode, renderSVG } from "uqr";
import { ShieldCheck } from "lucide-react";

import type { WalletCard } from "@/lib/billing";
import { cardGradient, cardTheme } from "@/lib/card-theme";
import { translate } from "@/lib/fleet-i18n";
import type { Lang } from "@/lib/fleet-i18n";

const INK = "#0A0C10";

export function BusinessCard({ card, lang, compact = false }: { card: WalletCard; lang: Lang; compact?: boolean }) {
  const palette = cardTheme(card.cardAccent);
  const gradient = cardGradient(card.cardAccent);
  const initials = card.companyName.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  const qr = renderSVG(card.url, { ecc: "M", border: 4, pixelSize: 8, blackColor: INK, whiteColor: "#FFFFFF" });
  return (
    <article className="overflow-hidden rounded-[24px] border bg-[#0A0C10] text-left text-[#F4F1EA] shadow-2xl" style={{ borderColor: palette.base }}>
      <div className="h-1.5" style={{ background: gradient }} />
      <div className="p-5">
        <div className="flex items-center gap-3">
          {card.logoUrl ? (
            <img src={card.logoUrl} alt={card.companyName} className="size-14 rounded-full object-cover" />
          ) : (
            <span style={{ background: gradient }} className="grid size-14 shrink-0 place-items-center rounded-full text-[20px] font-black text-[#0A0C10]">{initials}</span>
          )}
          <div className="min-w-0">
            <h2 className="break-words text-[20px] font-bold leading-tight">{card.companyName}</h2>
            {card.driverName && <p className="text-[14px] text-[#C7CCD3]">{card.driverName}</p>}
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3 text-[15px]">
          <Item accent={palette.light} label="USDOT" value={card.usdot} />
          <Item accent={palette.light} label="MC" value={card.mc} />
          <Item accent={palette.light} label={translate(lang, "fleetSize")} value={card.fleetSize ? String(card.fleetSize) : ""} />
          <Item accent={palette.light} label={translate(lang, "equipmentSpecs")} value={card.equipment} />
        </dl>
        {card.insurance && (
          <p className="mt-4 flex items-start gap-2 rounded-[14px] border px-3 py-2 text-[13px] font-semibold" style={{ borderColor: palette.base + "66" }}>
            <ShieldCheck className="size-5 shrink-0" style={{ color: palette.light }} /> {card.insurance}
          </p>
        )}
        {(card.usdot || card.mc || card.insurance) && (
          <p className="mt-2 text-[12px] text-[#C7CCD3]/70">
            {translate(lang, "selfReported")}
            {card.usdot && (
              <>
                {" · "}
                <a className="underline" target="_blank" rel="noreferrer" href={`https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=${card.usdot}`}>
                  {translate(lang, "lookupDot")}
                </a>
              </>
            )}
          </p>
        )}
        <div className={compact && (card.phone || card.email) ? "mt-4 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center" : "mt-4 flex flex-col gap-3"}>
          {(card.phone || card.email) && (
            <div className="flex min-w-0 flex-1 flex-col gap-1 break-words [overflow-wrap:anywhere] text-[13px]" style={{ color: palette.light }}>
              {card.phone && <a href={`tel:${card.phone.replace(/[^0-9+]/g, "")}`} className="underline-offset-2 hover:underline">{card.phone}</a>}
              {card.email && <a href={`mailto:${card.email}`} className="underline-offset-2 hover:underline">{card.email}</a>}
            </div>
          )}
          <div className={`${compact && (card.phone || card.email) ? "w-40 shrink-0 self-center" : "mx-auto w-48"} rounded-[16px] bg-white p-2 [&_svg]:h-auto [&_svg]:w-full`} role="img" aria-label={lang === "es" ? "Código QR de la tarjeta" : "Carrier business card QR code"} dangerouslySetInnerHTML={{ __html: qr }} />
        </div>
      </div>
    </article>
  );
}

function Item({ label, value, accent }: { label: string; value: string; accent: string }) {
  if (!value) return null;
  return (
    <div>
      <dt style={{ color: accent }} className="text-[11px] font-semibold uppercase tracking-wider">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

// Shares the QR as an image (iPhone offers "Save Image"), or downloads it where sharing files isn't available.
export async function saveQr(url: string, name: string): Promise<void> {
  const { data, size } = encode(url, { ecc: "M", border: 4 });
  const scale = Math.floor(1200 / size);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * scale;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.fillStyle = "#FFFFFF";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = INK;
  data.forEach((row, y) => row.forEach((on, x) => on && context.fillRect(x * scale, y * scale, scale, scale)));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return;
  const file = new File([blob], `${name}-qr.png`, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] });
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  URL.revokeObjectURL(link.href);
}

export async function shareLink(url: string, title: string): Promise<"shared" | "copied"> {
  if (navigator.share) {
    await navigator.share({ url, title });
    return "shared";
  }
  await navigator.clipboard.writeText(url);
  return "copied";
}
