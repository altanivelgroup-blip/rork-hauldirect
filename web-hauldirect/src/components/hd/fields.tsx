import { forwardRef } from "react";
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

const controlClass =
  "h-[52px] w-full rounded-[14px] border bg-[#1B222E] px-4 text-[17px] text-[#F4F1EA] placeholder:text-[#F4F1EA]/30 outline-none transition-[border-color,box-shadow] duration-150 focus:border-hd-gold focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--hd-gold)_18%,transparent)]";

export function Field({
  id,
  label,
  optional,
  error,
  hint,
  children,
  className,
}: {
  id: string;
  label: string;
  optional?: boolean;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="flex items-center gap-2 text-[13px] font-semibold text-[#F4F1EA]/70">
        {label}
        {optional && (
          <span className="rounded-full bg-[#C7CCD3]/10 px-2 py-px text-[10px] font-semibold tracking-wider text-[#C7CCD3]/80">
            OPTIONAL
          </span>
        )}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[13px] font-medium text-[#E5484D]">
          {error}
        </p>
      ) : hint ? (
        <div className="min-h-[18px] text-[13px] text-[#F4F1EA]/50">{hint}</div>
      ) : null}
    </div>
  );
}

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  function TextInput({ className, invalid, ...props }, ref) {
    return (
      <input
        ref={ref}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid && props.id ? `${props.id}-error` : undefined}
        className={cn(controlClass, invalid ? "border-[#E5484D]/70" : "border-hd-gold/18", className)}
        {...props}
      />
    );
  },
);

export const SelectInput = forwardRef<
  HTMLSelectElement,
  SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }
>(function SelectInput({ className, invalid, children, ...props }, ref) {
  return (
    <div className="relative">
      <select
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cn(
          controlClass,
          "appearance-none pr-10",
          invalid ? "border-[#E5484D]/70" : "border-hd-gold/18",
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <svg
        aria-hidden
        viewBox="0 0 12 8"
        className="pointer-events-none absolute right-4 top-1/2 h-2 w-3 -translate-y-1/2 text-hd-gold"
      >
        <path d="M1 1.5 6 6.5 11 1.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    </div>
  );
});
