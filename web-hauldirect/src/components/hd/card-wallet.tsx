import { Link } from "@tanstack/react-router";
import { CreditCard, ExternalLink, LockKeyhole, QrCode, Share2 } from "lucide-react";
import { useState } from "react";

import { BusinessCard, saveQr, shareLink } from "@/components/hd/business-card";
import type { CardWallet } from "@/lib/billing";
import { cardGradient, cardTheme } from "@/lib/card-theme";

// No sample company, QR or private contact data before authorization.
export function LockedCard({ connected = true }: { connected?: boolean }) {
  return (
    <section aria-label="Locked business card" className="rounded-[20px] border border-white/10 bg-[#141A24]/80 p-4">
      <div className="flex items-center gap-4">
        <div className="grid size-16 shrink-0 place-items-center rounded-xl border border-white/10 bg-[#0A0C10] text-[#C7CCD3]/50">
          <LockKeyhole className="size-7" aria-hidden />
        </div>
        <div>
          <h2 className="text-[17px] font-semibold">My QR business card</h2>
          <p className="mt-1 text-[13px] leading-relaxed text-[#C7CCD3]/65">
            {connected ? "Sign in to unlock your carrier card and share it with customers." : "Available once HaulDirect is connected and you sign in."}
          </p>
        </div>
      </div>
    </section>
  );
}

export function UnlockedCard({ wallet }: { wallet: CardWallet }) {
  const [note, setNote] = useState("");
  const card = wallet.card;
  const palette = cardTheme(card?.cardAccent);
  const buttonStyle = { borderColor: palette.base + "99", color: palette.light };
  const outline = "flex min-h-11 items-center justify-center gap-2 rounded-full border px-3 text-center text-[13px] font-semibold";
  async function share() {
    if (!card) return;
    setNote("");
    try {
      const result = await shareLink(card.url, card.companyName);
      setNote(result === "copied" ? "Card link copied." : "Card shared.");
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setNote("Couldn't share. Open the card or copy its browser address.");
    }
  }
  async function qr() {
    if (!card) return;
    setNote("");
    try { await saveQr(card.url, card.slug); }
    catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setNote("Couldn't save the QR. Try opening your card.");
    }
  }
  return (
    <section aria-label="My QR business card" className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <CreditCard className="size-5" style={{ color: palette.light }} />
        <h2 className="font-semibold">My QR business card</h2>
      </div>
      {card ? (
        <>
          <BusinessCard card={card} lang="en" compact />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => void share()} className={outline} style={buttonStyle}><Share2 className="size-4" /> Share card</button>
            <button type="button" onClick={() => void qr()} className={outline} style={buttonStyle}><QrCode className="size-4" /> Save QR</button>
          </div>
          <a href={card.url} className="flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-semibold text-[#0A0C10]" style={{ background: cardGradient(card.cardAccent) }} target="_blank" rel="noreferrer">
            <ExternalLink className="size-4" /> Open customer card
          </a>
          {note && <p role="status" className="text-[13px] text-[#C7CCD3]">{note}</p>}
        </>
      ) : (
        <div className="rounded-[20px] border border-white/10 bg-[#141A24] p-4">
          <p className="text-[16px] font-semibold">Your company card is not set up yet.</p>
          <p className="mt-2 text-[13px] text-[#C7CCD3]/75">{wallet.role === "owner" ? "Open your dashboard and select My QR Card to enter your company information and choose your color." : "Ask your carrier to set up the company card."}</p>
          {wallet.role === "owner" && <Link to="/dashboard" className="mt-3 block text-[14px] font-semibold underline underline-offset-4" style={{ color: palette.light }}>Set up in dashboard</Link>}
        </div>
      )}
    </section>
  );
}
