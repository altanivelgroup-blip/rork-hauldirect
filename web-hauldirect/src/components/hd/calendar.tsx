import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { addDays, monthGrid } from "@/lib/haul";
import type { AvailabilityDay, DayState } from "@/lib/haul";
import { isoDate } from "@/lib/transport-request";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

export function AvailabilityCalendar({
  value,
  onChange,
  invalid,
}: {
  value: string;
  onChange: (iso: string) => void;
  invalid?: boolean;
}) {
  // UTC on both server and browser, so the first render matches (React #418) near midnight.
  const today = isoDate(new Date(), true);
  const initial = value && value >= today ? value : today;
  const [cursor, setCursor] = useState(() => {
    const [y, m] = initial.split("-").map(Number);
    return { year: y || new Date().getFullYear(), month: (m || 1) - 1 };
  });
  const from = `${cursor.year}-${String(cursor.month + 1).padStart(2, "0")}-01`;
  const to = addDays(from, 41);
  const query = useQuery({
    queryKey: ["availability", from],
    queryFn: async () => {
      const res = await fetch(`/api/availability?from=${from}&to=${to}`);
      const body = (await res.json()) as { days?: AvailabilityDay[] };
      return body.days ?? [];
    },
  });
  const states = useMemo(() => {
    const map = new Map<string, DayState>();
    for (const day of query.data ?? []) map.set(day.date, day.state);
    return map;
  }, [query.data]);
  const cells = monthGrid(cursor.year, cursor.month);
  const title = new Date(cursor.year, cursor.month, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });

  function shift(delta: number) {
    const next = new Date(cursor.year, cursor.month + delta, 1);
    setCursor({ year: next.getFullYear(), month: next.getMonth() });
  }

  return (
    <div className={cn("rounded-[16px] border bg-[#1B222E] p-3", invalid ? "border-[#E5484D]/70" : "border-[#C9A24B]/25")}>
      <div className="flex items-center justify-between px-1">
        <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="grid size-9 place-items-center rounded-full text-[#E8C979] active:scale-95">
          <ChevronLeft className="size-5" />
        </button>
        <p className="text-[15px] font-semibold">{title}</p>
        <button type="button" aria-label="Next month" onClick={() => shift(1)} className="grid size-9 place-items-center rounded-full text-[#E8C979] active:scale-95">
          <ChevronRight className="size-5" />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-7 text-center text-[11px] font-semibold tracking-wider text-[#C7CCD3]/70">
        {WEEKDAYS.map((day, index) => (
          <span key={`${day}-${index}`}>{day}</span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((cell) => {
          const state = states.get(cell.iso) ?? "open";
          const past = cell.iso < today;
          const booked = state === "booked";
          const selected = cell.iso === value;
          const disabled = !cell.inMonth || past || booked;
          return (
            <button
              key={cell.iso}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              aria-label={booked ? `${cell.iso} booked` : cell.iso}
              onClick={() => onChange(cell.iso)}
              className={cn(
                "relative flex h-11 flex-col items-center justify-center rounded-[10px] text-[14px] font-semibold tabular transition-transform active:scale-95 disabled:active:scale-100",
                !cell.inMonth && "invisible",
                selected && "bg-gold text-[#0A0C10]",
                !selected && !disabled && "text-[#F4F1EA] hover:bg-[#C9A24B]/10",
                disabled && cell.inMonth && "text-[#F4F1EA]/28",
              )}
            >
              {Number(cell.iso.slice(-2))}
              {cell.inMonth && !past && !selected && (
                <span
                  className={cn(
                    "absolute bottom-1 size-1 rounded-full",
                    state === "booked" ? "bg-[#E5484D]" : state === "limited" ? "bg-[#E8C979]" : "bg-[#34C759]",
                  )}
                />
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-3 px-1 text-[11px] font-semibold tracking-wide text-[#C7CCD3]/80">
        <Legend dot="bg-[#34C759]" label="Open" />
        <Legend dot="bg-[#E8C979]" label="Limited" />
        <Legend dot="bg-[#E5484D]" label="Booked" />
      </div>
      <p className="mt-2 px-1 text-[12px] leading-snug text-[#F4F1EA]/50">
        A date is requested until an operator confirms it. Booked days can&apos;t be selected, and nothing is held yet.
      </p>
    </div>
  );
}

function Legend({ dot, label }: { dot: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-1.5 rounded-full", dot)} /> {label}
    </span>
  );
}
