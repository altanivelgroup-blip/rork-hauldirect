import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  Car,
  CheckCircle2,
  FlaskConical,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  Phone,
  ShieldCheck,
  User,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { Badge, Card, GoldButton, SectionTitle, Wordmark } from "@/components/hd/brand";
import { AvailabilityCalendar } from "@/components/hd/calendar";
import { Field, SelectInput, TextInput } from "@/components/hd/fields";
import { getPublicConfig } from "@/lib/config.functions";
import { seo } from "@/lib/seo";
import {
  formatPhone,
  formatPickupDate,
  maxVehicleYear,
  MIN_VEHICLE_YEAR,
  transportRequestSchema,
} from "@/lib/transport-request";
import type { SubmitResponse, TransportRequestInput } from "@/lib/transport-request";

export const Route = createFileRoute("/")({
  loader: () => getPublicConfig(),
  head: (ctx) =>
    seo(ctx, {
      title: "Request a Transport · HaulDirect",
      description: "Request door-to-door vehicle transport from HaulDirect. No account needed.",
      image: "/images/hero-escalade-trailer.webp",
    }),
  component: RequestTransportPage,
});

const COMMON_MAKES = [
  "Acura", "Audi", "BMW", "Buick", "Cadillac", "Chevrolet", "Chrysler", "Dodge", "Ford", "Genesis", "GMC", "Honda",
  "Hyundai", "Infiniti", "Jaguar", "Jeep", "Kia", "Land Rover", "Lexus", "Lincoln", "Lucid", "Mazda", "Mercedes-Benz",
  "Mini", "Mitsubishi", "Nissan", "Porsche", "Ram", "Rivian", "Subaru", "Tesla", "Toyota", "Volkswagen", "Volvo",
];

type Submitted = { reference: string; mode: "live" | "demo"; values: TransportRequestInput };

function RequestTransportPage() {
  const config = Route.useLoaderData();
  const [submitted, setSubmitted] = useState<Submitted | null>(null);
  const isDemo = config.mode === "demo";

  return (
    <div className="min-h-dvh bg-[#0A0C10]">
      <div className="mx-auto w-full max-w-[1180px] lg:grid lg:grid-cols-[minmax(0,1fr)_520px] lg:gap-10 lg:px-8 lg:py-8">
        <Hero />
        <main className="relative z-10 -mt-20 px-4 pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:px-6 lg:mt-0 lg:px-0">
          {isDemo && <DemoBanner />}
          {submitted ? (
            <SuccessView submitted={submitted} onReset={() => setSubmitted(null)} />
          ) : (
            <RequestForm demo={isDemo} onSubmitted={setSubmitted} />
          )}
          <footer className="mt-8 flex flex-col items-center gap-3 text-center text-[12px] text-[#F4F1EA]/40">
            <p className="flex items-center gap-1.5">
              <Lock className="size-3.5" /> Your details are used only to arrange this transport.
            </p>
          </footer>
        </main>
      </div>
    </div>
  );
}

function Hero() {
  return (
    <header className="relative h-[52svh] min-h-[380px] overflow-hidden lg:sticky lg:top-8 lg:h-[calc(100dvh-4rem)] lg:rounded-[28px] lg:border lg:border-[#C9A24B]/25">
      <img
        src="/images/hero-escalade-trailer.webp"
        alt="Black Cadillac Escalade on a HaulDirect trailer at sunset"
        className="absolute inset-0 h-full w-full scale-105 object-cover object-[62%_center]"
        fetchPriority="high"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#0A0C10]/75 via-[#0A0C10]/10 to-[#0A0C10]" />
      <div className="absolute inset-0 bg-[radial-gradient(120%_60%_at_50%_0%,rgba(15,26,43,0.85),transparent_70%)]" />
      <div className="relative flex h-full flex-col px-5 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-8 lg:p-10">
        <div className="flex items-center justify-between gap-3">
          <Wordmark size="md" className="animate-rise" />
          {/* A plain link outside the form: it navigates away without validating or sending anything. */}
          <Link
            to="/operator/sign-in"
            className="animate-rise flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[#C9A24B]/50 bg-[#0A0C10]/60 px-3.5 text-[13px] font-semibold text-[#E8C979] backdrop-blur-md transition-transform hover:border-[#E8C979] active:scale-95 sm:px-4 sm:text-[14px]"
          >
            <KeyRound className="size-4" aria-hidden /> Operator Sign In
          </Link>
        </div>
        <div className="mt-auto pb-28 lg:pb-4">
          <p className="animate-rise text-[12px] font-semibold tracking-[0.28em] text-[#E8C979] [animation-delay:80ms]">
            REQUEST TRANSPORT
          </p>
          <h1 className="animate-rise mt-3 max-w-[14ch] text-[38px] font-bold leading-[1.02] tracking-[-0.025em] text-[#F4F1EA] [animation-delay:140ms] sm:text-[48px] lg:text-[60px]">
            Your vehicle, moved with care.
          </h1>
          <p className="animate-rise mt-3 max-w-[38ch] text-[15px] leading-relaxed text-[#F4F1EA]/70 [animation-delay:200ms] lg:text-[17px]">
            Tell us what&apos;s moving and where. A HaulDirect operator will contact you to confirm pickup. No
            account needed.
          </p>
          <div className="animate-rise mt-5 hidden flex-wrap gap-2 [animation-delay:260ms] lg:flex">
            <Badge tone="silver">
              <ShieldCheck className="size-3.5" /> Door-to-door
            </Badge>
            <Badge tone="silver">
              <Car className="size-3.5" /> VIN optional
            </Badge>
            <Badge tone="silver">
              <Phone className="size-3.5" /> Personal confirmation
            </Badge>
          </div>
        </div>
      </div>
    </header>
  );
}

function DemoBanner() {
  return (
    <div
      role="status"
      className="animate-rise mb-4 flex gap-3 rounded-[18px] border border-dashed border-[#E8C979]/60 bg-[#1B222E]/95 p-4 backdrop-blur"
    >
      <FlaskConical className="mt-0.5 size-5 shrink-0 text-[#E8C979]" />
      <div>
        <p className="text-[14px] font-semibold text-[#E8C979]">Demo only</p>
        <p className="mt-0.5 text-[13px] leading-snug text-[#F4F1EA]/65">
          This form isn&apos;t connected to HaulDirect yet. Requests are checked but not saved or sent to an
          operator.
        </p>
      </div>
    </div>
  );
}

function usePlace(zip: string) {
  const valid = /^\d{5}$/.test(zip);
  return useQuery({
    queryKey: ["zip", zip],
    enabled: valid,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/api/zip/${zip}`);
      if (!res.ok) return null;
      return ((await res.json()) as { place: string | null }).place;
    },
  });
}

function PlaceHint({ zip }: { zip: string }) {
  const { data, isFetching } = usePlace(zip);
  if (!/^\d{5}$/.test(zip)) return null;
  if (isFetching) return <span className="text-[#F4F1EA]/40">Looking up…</span>;
  if (!data) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[#C7CCD3]">
      <MapPin className="size-3.5 text-[#C9A24B]" /> {data}
    </span>
  );
}

function RequestForm({ demo, onSubmitted }: { demo: boolean; onSubmitted: (s: Submitted) => void }) {
  const years = useMemo(() => {
    const list: string[] = [];
    for (let y = maxVehicleYear(); y >= MIN_VEHICLE_YEAR; y--) list.push(String(y));
    return list;
  }, []);
  const honeypot = useRef<HTMLInputElement>(null);
  const [vinState, setVinState] = useState<"idle" | "decoding" | "decoded" | "failed">("idle");

  const form = useForm<TransportRequestInput>({
    resolver: zodResolver(transportRequestSchema),
    mode: "onTouched",
    defaultValues: {
      vehicleYear: "",
      vehicleMake: "",
      vehicleModel: "",
      vin: "",
      pickupZip: "",
      deliveryZip: "",
      pickupDate: "",
      contactName: "",
      contactPhone: "",
      contactEmail: "",
    },
  });
  const { register, handleSubmit, formState, watch, setValue, setError } = form;
  const errors = formState.errors;
  const vin = watch("vin");
  const pickupZip = watch("pickupZip");
  const deliveryZip = watch("deliveryZip");
  const pickupDate = watch("pickupDate");

  // Decode a complete VIN with NHTSA and fill year / make / model.
  useEffect(() => {
    const value = vin.trim().toUpperCase();
    if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(value)) {
      setVinState("idle");
      return;
    }
    let cancelled = false;
    setVinState("decoding");
    fetch(`/api/vin/${value}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("decode failed");
        return (await res.json()) as { year: string; make: string; model: string };
      })
      .then((decoded) => {
        if (cancelled) return;
        const opts = { shouldValidate: true, shouldDirty: true } as const;
        if (years.includes(decoded.year)) setValue("vehicleYear", decoded.year, opts);
        setValue("vehicleMake", decoded.make, opts);
        setValue("vehicleModel", decoded.model, opts);
        setVinState("decoded");
      })
      .catch(() => {
        if (!cancelled) setVinState("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [vin, setValue, years]);

  const onSubmit = handleSubmit(async (values) => {
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...values, vin: values.vin.trim().toUpperCase(), website: honeypot.current?.value ?? "" }),
      });
      const body = (await res.json()) as SubmitResponse;
      if (!body.ok) {
        for (const [key, message] of Object.entries(body.fieldErrors ?? {})) {
          if (key in values) setError(key as keyof TransportRequestInput, { message });
        }
        toast.error(body.error);
        return;
      }
      onSubmitted({ reference: body.reference, mode: body.mode, values });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      toast.error("No connection. Check your signal and try again.");
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {/* Honeypot for bots; hidden from people and screen readers. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="website">Website</label>
        <input ref={honeypot} id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <Card className="animate-rise [animation-delay:120ms]">
        <SectionTitle step="01" title="Vehicle" />
        <div className="flex flex-col gap-4">
          <Field
            id="vin"
            label="VIN"
            optional
            error={errors.vin?.message}
            hint={
              vinState === "decoding" ? (
                <span className="inline-flex items-center gap-1.5 text-[#F4F1EA]/50">
                  <Loader2 className="size-3.5 animate-spin" /> Decoding with NHTSA…
                </span>
              ) : vinState === "decoded" ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-[#E8C979]">
                  <BadgeCheck className="size-4" /> VIN decoded · NHTSA
                </span>
              ) : vinState === "failed" ? (
                <span className="text-[#F4F1EA]/55">Couldn&apos;t decode this VIN. Enter the vehicle below.</span>
              ) : (
                "17 characters, on the dashboard or door jamb. Fills in the vehicle for you."
              )
            }
          >
            <TextInput
              id="vin"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              maxLength={17}
              placeholder="1HGCM82633A004352"
              className="font-mono tracking-[0.08em] uppercase"
              invalid={!!errors.vin}
              {...register("vin", {
                setValueAs: (v: string) => v.replace(/\s/g, "").toUpperCase(),
              })}
            />
          </Field>

          <Field id="vehicleYear" label="Year" error={errors.vehicleYear?.message}>
            <SelectInput id="vehicleYear" invalid={!!errors.vehicleYear} {...register("vehicleYear")}>
              <option value="" disabled>
                Select year
              </option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </SelectInput>
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field id="vehicleMake" label="Make" error={errors.vehicleMake?.message}>
              <TextInput
                id="vehicleMake"
                list="hd-makes"
                autoComplete="off"
                autoCapitalize="words"
                placeholder="Cadillac"
                invalid={!!errors.vehicleMake}
                {...register("vehicleMake")}
              />
              <datalist id="hd-makes">
                {COMMON_MAKES.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </Field>
            <Field id="vehicleModel" label="Model" error={errors.vehicleModel?.message}>
              <TextInput
                id="vehicleModel"
                autoComplete="off"
                autoCapitalize="words"
                placeholder="Escalade"
                invalid={!!errors.vehicleModel}
                {...register("vehicleModel")}
              />
            </Field>
          </div>
        </div>
      </Card>

      <Card className="animate-rise [animation-delay:180ms]">
        <SectionTitle step="02" title="Route & pickup" />
        <div className="relative flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <Field id="pickupZip" label="Pickup ZIP" error={errors.pickupZip?.message} hint={<PlaceHint zip={pickupZip} />}>
              <TextInput
                id="pickupZip"
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={5}
                placeholder="78717"
                className="tabular"
                invalid={!!errors.pickupZip}
                {...register("pickupZip", { setValueAs: (v: string) => v.replace(/\D/g, "").slice(0, 5) })}
              />
            </Field>
            <Field
              id="deliveryZip"
              label="Delivery ZIP"
              error={errors.deliveryZip?.message}
              hint={<PlaceHint zip={deliveryZip} />}
            >
              <TextInput
                id="deliveryZip"
                inputMode="numeric"
                autoComplete="off"
                maxLength={5}
                placeholder="78704"
                className="tabular"
                invalid={!!errors.deliveryZip}
                {...register("deliveryZip", { setValueAs: (v: string) => v.replace(/\D/g, "").slice(0, 5) })}
              />
            </Field>
          </div>
          <Field id="pickupDate" label="Preferred pickup date" error={errors.pickupDate?.message}>
            <AvailabilityCalendar
              value={pickupDate}
              invalid={!!errors.pickupDate}
              onChange={(iso) => setValue("pickupDate", iso, { shouldValidate: true, shouldDirty: true })}
            />
            <input type="hidden" id="pickupDate" {...register("pickupDate")} />
          </Field>
        </div>
      </Card>

      <Card className="animate-rise [animation-delay:240ms]">
        <SectionTitle step="03" title="Your contact" />
        <div className="flex flex-col gap-4">
          <Field id="contactName" label="Full name" error={errors.contactName?.message}>
            <TextInput
              id="contactName"
              autoComplete="name"
              autoCapitalize="words"
              placeholder="Jordan Reyes"
              invalid={!!errors.contactName}
              {...register("contactName")}
            />
          </Field>
          <Field id="contactPhone" label="Mobile phone" error={errors.contactPhone?.message}>
            <TextInput
              id="contactPhone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="(512) 555-0142"
              invalid={!!errors.contactPhone}
              {...register("contactPhone")}
            />
          </Field>
          <Field id="contactEmail" label="Email" error={errors.contactEmail?.message}>
            <TextInput
              id="contactEmail"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="off"
              placeholder="you@example.com"
              invalid={!!errors.contactEmail}
              {...register("contactEmail")}
            />
          </Field>
        </div>
      </Card>

      <div className="animate-rise mt-2 flex flex-col gap-3 [animation-delay:300ms]">
        <GoldButton type="submit" loading={formState.isSubmitting}>
          {demo ? "Send Demo Request" : "Request Transport"} <ArrowRight className="size-5" />
        </GoldButton>
        <p className="text-center text-[12px] leading-snug text-[#F4F1EA]/45">
          {demo
            ? "Demo only: nothing is saved or sent while HaulDirect is being connected."
            : "By sending, you agree that a HaulDirect operator may call, text or email you about this transport."}
        </p>
      </div>
    </form>
  );
}

function SuccessView({ submitted, onReset }: { submitted: Submitted; onReset: () => void }) {
  const { values, reference, mode } = submitted;
  const pickup = usePlace(values.pickupZip).data;
  const delivery = usePlace(values.deliveryZip).data;
  return (
    <Card className="animate-rise relative overflow-hidden p-6">
      <div className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-[#C9A24B]/15 blur-3xl" />
      <div className="flex flex-col items-center text-center">
        <div className="animate-seal bg-gold grid size-16 place-items-center rounded-full shadow-[0_10px_40px_-8px_rgba(232,201,121,0.7)]">
          <CheckCircle2 className="size-9 text-[#0A0C10]" strokeWidth={2.2} />
        </div>
        {mode === "demo" ? (
          <>
            <div className="mt-4">
              <Badge tone="gold">
                <FlaskConical className="size-3.5" /> DEMO ONLY · NOT SENT
              </Badge>
            </div>
            <h2 className="mt-3 text-[26px] font-bold tracking-tight">Demo request checked</h2>
            <p className="mt-2 max-w-[34ch] text-[14px] leading-relaxed text-[#F4F1EA]/65">
              Everything looks right, but this demo isn&apos;t connected to HaulDirect yet, so no operator will
              receive it.
            </p>
          </>
        ) : (
          <>
            <h2 className="mt-4 text-[26px] font-bold tracking-tight">Request received</h2>
            <p className="mt-2 max-w-[36ch] text-[14px] leading-relaxed text-[#F4F1EA]/65">
              A HaulDirect operator will contact you at {formatPhone(values.contactPhone)} to confirm your pickup.
              {formatPickupDate(values.pickupDate)} is requested until they confirm it. Nothing is held yet.
            </p>
          </>
        )}
        <p className="mt-5 text-[11px] font-semibold tracking-[0.28em] text-[#C7CCD3]/60">REFERENCE</p>
        <p className="text-gold mt-1 font-mono text-[24px] font-bold tracking-[0.12em]">{reference}</p>
      </div>

      <div className="mt-6 divide-y divide-[#C9A24B]/15 rounded-[14px] bg-[#1B222E] px-4">
        <SummaryRow icon={<Car className="size-4" />} label="Vehicle">
          {values.vehicleYear} {values.vehicleMake} {values.vehicleModel}
          {values.vin && <span className="block font-mono text-[12px] text-[#F4F1EA]/50">{values.vin}</span>}
        </SummaryRow>
        <SummaryRow icon={<MapPin className="size-4" />} label="Route">
          {pickup ?? values.pickupZip} → {delivery ?? values.deliveryZip}
          <span className="block text-[12px] text-[#F4F1EA]/50 tabular">
            {values.pickupZip} → {values.deliveryZip}
          </span>
        </SummaryRow>
        <SummaryRow icon={<CalendarDays className="size-4" />} label="Pickup">
          {formatPickupDate(values.pickupDate)}
        </SummaryRow>
        <SummaryRow icon={<User className="size-4" />} label="Contact">
          {values.contactName}
          <span className="block text-[12px] text-[#F4F1EA]/50">{values.contactEmail}</span>
        </SummaryRow>
      </div>

      <button
        type="button"
        onClick={onReset}
        className="mt-6 w-full rounded-full border border-[#C9A24B]/50 py-3.5 text-[15px] font-semibold text-[#E8C979] transition-transform active:scale-[0.97]"
      >
        Request another vehicle
      </button>
    </Card>
  );
}

function SummaryRow({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-3.5">
      <span className="mt-0.5 text-[#C9A24B]">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold tracking-[0.18em] text-[#C7CCD3]/55">{label.toUpperCase()}</p>
        <div className="mt-0.5 text-[15px] font-medium">{children}</div>
      </div>
    </div>
  );
}
