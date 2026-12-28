import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/utils";

export function Wordmark({ size = "md", className }: { size?: "sm" | "md" | "lg"; className?: string }) {
  const hd = size === "lg" ? "text-[44px]" : size === "md" ? "text-[32px]" : "text-[22px]";
  const name = size === "lg" ? "text-[15px]" : size === "md" ? "text-[12px]" : "text-[10px]";
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <span className={cn("text-chrome font-black italic leading-none tracking-[-0.06em]", hd)} aria-hidden>
        HD
      </span>
      <span className="flex flex-col leading-none">
        <span className={cn("text-gold font-black tracking-[0.22em]", name)}>HAULDIRECT</span>
        {size !== "sm" && (
          <span className="mt-1 text-[8.5px] font-semibold tracking-[0.32em] text-[#C7CCD3]/80">
            PREMIUM AUTO TRANSPORT
          </span>
        )}
      </span>
    </div>
  );
}

export function GoldButton({
  children,
  loading,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={cn(
        "bg-gold relative inline-flex h-14 w-full items-center justify-center gap-2 overflow-hidden rounded-full px-6 text-[17px] font-semibold text-[#0A0C10] shadow-[0_10px_30px_-10px_color-mix(in_srgb,var(--hd-gold)_60%,transparent)] transition-transform duration-200 ease-out active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
    >
      {loading ? <Loader2 className="size-5 animate-spin" /> : children}
    </button>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={cn(
        "rounded-[18px] border border-hd-gold/40 bg-[#141A24] p-5 shadow-[0_18px_40px_-24px_rgba(0,0,0,0.9)]",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function SectionTitle({ step, title, hint }: { step?: string; title: string; hint?: string }) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-3">
      <div className="flex items-baseline gap-2.5">
        {step && <span className="text-gold text-[13px] font-black tabular tracking-widest">{step}</span>}
        <h2 className="text-[17px] font-semibold tracking-tight">{title}</h2>
      </div>
      {hint && <span className="text-[12px] font-medium text-[#F4F1EA]/45">{hint}</span>}
    </div>
  );
}

export function Badge({ tone = "gold", children }: { tone?: "gold" | "silver" | "success" | "danger"; children: ReactNode }) {
  const tones = {
    gold: "border-hd-gold/50 bg-hd-gold/12 text-hd-gold-hi",
    silver: "border-[#C7CCD3]/30 bg-[#C7CCD3]/8 text-[#C7CCD3]",
    success: "border-[#34C759]/40 bg-[#34C759]/12 text-[#34C759]",
    danger: "border-[#E5484D]/40 bg-[#E5484D]/12 text-[#E5484D]",
  } as const;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wide",
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}
