import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { Auth, User } from "firebase/auth";
import {
  ArrowRight,
  CalendarDays,
  Car,
  CircleAlert,
  Database,
  FlaskConical,
  Inbox,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { Badge, Card, GoldButton, Wordmark } from "@/components/hd/brand";
import { Field, TextInput } from "@/components/hd/fields";
import { getPublicConfig } from "@/lib/config.functions";
import { authErrorMessage, getOperatorAuth } from "@/lib/firebase-client";
import { seo } from "@/lib/seo";
import { formatPhone, formatPickupDate, isoDate } from "@/lib/transport-request";
import type { PublicConfig, TransportRequestRecord } from "@/lib/transport-request";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/operator")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Operator Dashboard · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: OperatorPage,
});

type AuthState = { status: "loading" } | { status: "signed-out"; auth: Auth } | { status: "signed-in"; auth: Auth; user: User };

function OperatorPage() {
  const config = Route.useLoaderData();
  const firebase = config.firebase;
  const [state, setState] = useState<AuthState>({ status: "loading" });

  useEffect(() => {
    if (!firebase) return;
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      const auth = await getOperatorAuth(firebase);
      const { onAuthStateChanged } = await import("firebase/auth");
      if (cancelled) return;
      unsubscribe = onAuthStateChanged(auth, (user) => {
        setState(user ? { status: "signed-in", auth, user } : { status: "signed-out", auth });
      });
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [firebase]);

  return (
    <div className="relative min-h-dvh overflow-hidden bg-[#0A0C10]">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(90%_100%_at_50%_0%,#0F1A2B_0%,transparent_70%)]" />
      {!firebase ? (
        <NotConnected config={config} />
      ) : state.status === "loading" ? (
        <div className="grid min-h-dvh place-items-center">
          <Loader2 className="size-7 animate-spin text-[#C9A24B]" />
        </div>
      ) : state.status === "signed-out" ? (
        <SignIn auth={state.auth} config={config} />
      ) : (
        <Dashboard auth={state.auth} user={state.user} />
      )}
    </div>
  );
}

function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative grid min-h-dvh lg:grid-cols-[1fr_520px]">
      <div className="relative hidden overflow-hidden lg:block">
        <img
          src="/images/escalade-featured.webp"
          alt="Black Cadillac Escalade at dusk"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-[#0A0C10]/30 to-[#0A0C10]" />
        <div className="absolute bottom-10 left-10">
          <p className="text-[12px] font-semibold tracking-[0.28em] text-[#E8C979]">OPERATOR CONSOLE</p>
          <p className="mt-2 max-w-[18ch] text-[40px] font-bold leading-tight tracking-tight">
            Every request, the moment it lands.
          </p>
        </div>
      </div>
      <div className="relative flex flex-col px-5 pb-10 pt-[max(1.5rem,env(safe-area-inset-top))] sm:px-10">
        <Link to="/" aria-label="HaulDirect home">
          <Wordmark size="md" />
        </Link>
        <div className="my-auto w-full max-w-[420px] self-center py-10">{children}</div>
      </div>
    </div>
  );
}

function SetupRow({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <div className="flex gap-3 py-3">
      <span
        className={cn(
          "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border",
          ok ? "border-[#34C759]/50 text-[#34C759]" : "border-[#E8C979]/50 text-[#E8C979]",
        )}
      >
        {ok ? <ShieldCheck className="size-3.5" /> : <CircleAlert className="size-3.5" />}
      </span>
      <div>
        <p className="text-[15px] font-semibold">{label}</p>
        <p className="text-[13px] text-[#F4F1EA]/55">{detail}</p>
      </div>
    </div>
  );
}

function NotConnected({ config }: { config: PublicConfig }) {
  return (
    <AuthShell>
      <Badge tone="gold">
        <FlaskConical className="size-3.5" /> SETUP NEEDED
      </Badge>
      <h1 className="mt-4 text-[30px] font-bold tracking-tight">Operator sign-in isn&apos;t connected yet</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-[#F4F1EA]/60">
        The dashboard signs operators in with Firebase Email/Password on the HaulDirect project
        (hauldirect-16e5a). It opens as soon as the project is connected.
      </p>
      <Card className="mt-6 divide-y divide-[#C9A24B]/15 py-1">
        <SetupRow ok={config.firebase !== null} label="Firebase web config" detail="Lets operators sign in." />
        <SetupRow
          ok={config.mode === "live"}
          label="Server access to Firestore"
          detail={
            config.mode === "live"
              ? "Requests are saved to Firestore."
              : "Until connected, public requests are demo-only and not saved."
          }
        />
      </Card>
      <Link
        to="/"
        className="mt-6 inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#E8C979] underline-offset-4 hover:underline"
      >
        View the request form <ArrowRight className="size-4" />
      </Link>
    </AuthShell>
  );
}

function SignIn({ auth, config }: { auth: Auth; config: PublicConfig }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { signInWithEmailAndPassword } = await import("firebase/auth");
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (e) {
      setError(authErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function sendReset() {
    if (!email.trim()) {
      setError("Enter your email first, then tap “Forgot password”.");
      return;
    }
    try {
      const { sendPasswordResetEmail } = await import("firebase/auth");
      await sendPasswordResetEmail(auth, email.trim());
    } catch {
      // Same answer either way, so the form never reveals which emails have accounts.
    }
    setError(null);
    setResetSent(true);
  }

  return (
    <AuthShell>
      <p className="text-[12px] font-semibold tracking-[0.28em] text-[#E8C979]">OPERATOR CONSOLE</p>
      <h1 className="mt-3 text-[32px] font-bold tracking-tight">Sign in</h1>
      <p className="mt-1.5 text-[15px] text-[#F4F1EA]/60">Transport requests from your QR code land here.</p>
      {config.mode === "demo" && (
        <div className="mt-5 flex gap-2.5 rounded-[14px] border border-dashed border-[#E8C979]/50 p-3 text-[13px] text-[#F4F1EA]/65">
          <FlaskConical className="mt-0.5 size-4 shrink-0 text-[#E8C979]" />
          Server access to Firestore isn&apos;t connected yet, so public requests are demo-only.
        </div>
      )}
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
        <Field id="email" label="Email">
          <TextInput
            id="email"
            type="email"
            autoComplete="username"
            autoCapitalize="off"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="dispatch@hauldirect.com"
          />
        </Field>
        <Field id="password" label="Password">
          <TextInput
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {error && (
          <p role="alert" className="flex items-start gap-2 text-[14px] text-[#E5484D]">
            <CircleAlert className="mt-0.5 size-4 shrink-0" /> {error}
          </p>
        )}
        {resetSent && (
          <p className="text-[14px] text-[#C7CCD3]">If that email has an operator account, a reset link is on its way.</p>
        )}
        <GoldButton type="submit" loading={busy} className="mt-2">
          <KeyRound className="size-5" /> Sign In
        </GoldButton>
        <button
          type="button"
          onClick={sendReset}
          className="self-center text-[14px] font-semibold text-[#C7CCD3]/70 underline-offset-4 hover:underline"
        >
          Forgot password
        </button>
      </form>
    </AuthShell>
  );
}

type ListResponse = { mode: "live" | "demo"; operator: string; requests: TransportRequestRecord[] };
class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

type Filter = "all" | "upcoming" | "week" | "past";

function Dashboard({ auth, user }: { auth: Auth; user: User }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const query = useQuery({
    queryKey: ["requests", user.uid],
    refetchInterval: 60_000,
    retry: (count, error) => !(error instanceof ApiError && (error.status === 401 || error.status === 403)) && count < 2,
    queryFn: async (): Promise<ListResponse> => {
      const token = await user.getIdToken();
      const res = await fetch("/api/requests", { headers: { authorization: `Bearer ${token}` } });
      const body = (await res.json()) as ListResponse & { error?: string };
      if (!res.ok) throw new ApiError(body.error ?? "Couldn't load requests.", res.status);
      return body;
    },
  });

  async function signOut() {
    const { signOut: firebaseSignOut } = await import("firebase/auth");
    await firebaseSignOut(auth);
  }

  const today = isoDate(new Date());
  const weekAhead = isoDate(new Date(Date.now() + 7 * 24 * 3600 * 1000));
  const requests = useMemo(() => query.data?.requests ?? [], [query.data]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (filter === "upcoming" && r.pickupDate < today) return false;
      if (filter === "week" && (r.pickupDate < today || r.pickupDate > weekAhead)) return false;
      if (filter === "past" && r.pickupDate >= today) return false;
      if (!q) return true;
      return [
        r.reference,
        r.contactName,
        r.contactEmail,
        r.contactPhone,
        r.vehicleMake,
        r.vehicleModel,
        String(r.vehicleYear),
        r.vin ?? "",
        r.pickupZip,
        r.deliveryZip,
        r.pickupPlace ?? "",
        r.deliveryPlace ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [requests, search, filter, today, weekAhead]);

  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const stats = {
    total: requests.length,
    thisWeek: requests.filter((r) => Date.parse(r.createdAt) >= weekAgo).length,
    pickupsSoon: requests.filter((r) => r.pickupDate >= today && r.pickupDate <= weekAhead).length,
  };

  const forbidden = query.error instanceof ApiError && query.error.status === 403;

  return (
    <div className="relative mx-auto w-full max-w-[1180px] px-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6 lg:px-8">
      <header className="flex items-center justify-between gap-3 py-2">
        <Link to="/" aria-label="HaulDirect request form">
          <Wordmark size="sm" />
        </Link>
        <div className="flex items-center gap-2">
          <span className="hidden max-w-[220px] truncate text-[13px] text-[#F4F1EA]/55 sm:block">{user.email}</span>
          <button
            type="button"
            onClick={signOut}
            aria-label="Sign out"
            className="grid size-10 place-items-center rounded-full border border-[#C9A24B]/30 bg-[#141A24] text-[#C7CCD3] transition-transform active:scale-95"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </header>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[12px] font-semibold tracking-[0.28em] text-[#E8C979]">OPERATOR CONSOLE</p>
          <h1 className="mt-2 text-[32px] font-bold leading-none tracking-tight sm:text-[40px]">Transport requests</h1>
        </div>
        <div className="flex items-center gap-2">
          {query.data &&
            (query.data.mode === "live" ? (
              <Badge tone="success">
                <Database className="size-3.5" /> LIVE · FIRESTORE
              </Badge>
            ) : (
              <Badge tone="gold">
                <FlaskConical className="size-3.5" /> DEMO · NOT SAVING
              </Badge>
            ))}
          <button
            type="button"
            onClick={() => void query.refetch()}
            aria-label="Refresh"
            className="grid size-10 place-items-center rounded-full border border-[#C9A24B]/30 bg-[#141A24] text-[#E8C979] transition-transform active:scale-95"
          >
            <RefreshCw className={cn("size-4", query.isFetching && "animate-spin")} />
          </button>
        </div>
      </div>

      {forbidden ? (
        <Card className="mt-8 text-center">
          <CircleAlert className="mx-auto size-8 text-[#E5484D]" />
          <p className="mt-3 text-[17px] font-semibold">Not an operator account</p>
          <p className="mx-auto mt-1 max-w-[40ch] text-[14px] text-[#F4F1EA]/60">{query.error?.message}</p>
          <button
            type="button"
            onClick={signOut}
            className="mt-5 rounded-full border border-[#C9A24B]/50 px-5 py-2.5 text-[14px] font-semibold text-[#E8C979]"
          >
            Sign in with another account
          </button>
        </Card>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-3 gap-3">
            <Stat label="Total" value={stats.total} loading={query.isPending} />
            <Stat label="New this week" value={stats.thisWeek} loading={query.isPending} />
            <Stat label="Pickups ≤ 7 days" value={stats.pickupsSoon} loading={query.isPending} accent />
          </div>

          <div className="sticky top-0 z-20 -mx-4 mt-6 bg-[#0A0C10]/85 px-4 py-3 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-[#C9A24B]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, vehicle, VIN, ZIP or reference"
                className="h-12 w-full rounded-full border border-[#C9A24B]/20 bg-[#141A24] pl-11 pr-4 text-[16px] outline-none placeholder:text-[#F4F1EA]/35 focus:border-[#C9A24B]"
              />
            </div>
            <div className="mt-3 flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
              {(
                [
                  ["all", "All"],
                  ["upcoming", "Upcoming pickups"],
                  ["week", "Next 7 days"],
                  ["past", "Past pickup date"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={cn(
                    "shrink-0 rounded-full border px-4 py-2 text-[13px] font-semibold transition-colors",
                    filter === id
                      ? "bg-gold border-transparent text-[#0A0C10]"
                      : "border-[#C9A24B]/25 bg-[#141A24] text-[#F4F1EA]/70",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {query.isPending ? (
            <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-[248px] animate-pulse rounded-[18px] border border-[#C9A24B]/15 bg-[#141A24]" />
              ))}
            </div>
          ) : query.isError ? (
            <Card className="mt-6 text-center">
              <p className="text-[16px] font-semibold">Couldn&apos;t load requests</p>
              <p className="mt-1 text-[14px] text-[#F4F1EA]/60">{query.error.message}</p>
              <button
                type="button"
                onClick={() => void query.refetch()}
                className="mt-4 rounded-full border border-[#C9A24B]/50 px-5 py-2.5 text-[14px] font-semibold text-[#E8C979]"
              >
                Try again
              </button>
            </Card>
          ) : visible.length === 0 ? (
            <EmptyState demo={query.data.mode === "demo"} filtered={requests.length > 0} />
          ) : (
            <ul className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {visible.map((r, i) => (
                <RequestCard key={r.id} request={r} today={today} index={i} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ label, value, loading, accent }: { label: string; value: number; loading: boolean; accent?: boolean }) {
  return (
    <div className="rounded-[18px] border border-[#C9A24B]/25 bg-[#141A24] p-3.5 sm:p-5">
      <p className="text-[11px] font-semibold leading-tight tracking-wide text-[#C7CCD3]/60 sm:text-[12px]">{label}</p>
      <p className={cn("mt-1.5 text-[28px] font-bold leading-none tabular sm:text-[36px]", accent && "text-gold")}>
        {loading ? "–" : value}
      </p>
    </div>
  );
}

function EmptyState({ demo, filtered }: { demo: boolean; filtered: boolean }) {
  return (
    <div className="mt-10 flex flex-col items-center text-center">
      <div className="grid size-16 place-items-center rounded-full border border-[#C9A24B]/40 bg-[#141A24]">
        <Inbox className="size-7 text-[#C9A24B]" />
      </div>
      <p className="mt-4 text-[18px] font-semibold">{filtered ? "No matching requests" : "No requests yet"}</p>
      <p className="mt-1 max-w-[40ch] text-[14px] text-[#F4F1EA]/55">
        {filtered
          ? "Try another search or filter."
          : demo
            ? "Firestore isn't connected yet, so public requests are demo-only and won't appear here."
            : "When a customer scans your QR code and sends a request, it appears here."}
      </p>
      {!filtered && (
        <Link
          to="/"
          className="mt-5 inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#E8C979] underline-offset-4 hover:underline"
        >
          Open the request form <ArrowRight className="size-4" />
        </Link>
      )}
    </div>
  );
}

function relativeTime(iso: string): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const minutes = Math.round((Date.now() - then) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(then).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function RequestCard({ request: r, today, index }: { request: TransportRequestRecord; today: string; index: number }) {
  const past = r.pickupDate < today;
  return (
    <li
      className="animate-rise flex flex-col rounded-[18px] border border-[#C9A24B]/40 bg-[#141A24] p-5 shadow-[0_18px_40px_-24px_rgba(0,0,0,0.9)]"
      style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[13px] font-semibold tracking-[0.1em] text-[#E8C979]">{r.reference}</span>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-[#F4F1EA]/45">{relativeTime(r.createdAt)}</span>
          <Badge tone={r.status === "new" ? "gold" : "silver"}>{r.status.toUpperCase()}</Badge>
        </div>
      </div>

      <div className="mt-3 flex items-start gap-3">
        <Car className="mt-1 size-5 shrink-0 text-[#C9A24B]" />
        <div className="min-w-0">
          <p className="text-[19px] font-semibold leading-tight">
            {r.vehicleYear} {r.vehicleMake} {r.vehicleModel}
          </p>
          {r.vin && <p className="mt-0.5 truncate font-mono text-[12px] text-[#F4F1EA]/45">VIN {r.vin}</p>}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-[14px_1fr] gap-x-3 rounded-[14px] bg-[#1B222E] p-3.5">
        <span className="mt-1.5 size-2.5 rounded-full border-2 border-[#C9A24B]" />
        <p className="text-[14px]">
          <span className="font-semibold">{r.pickupPlace ?? "Pickup"}</span>{" "}
          <span className="text-[#F4F1EA]/50 tabular">{r.pickupZip}</span>
        </p>
        <span className="mx-auto my-1 h-4 w-px bg-gradient-to-b from-[#C9A24B] to-[#C9A24B]/20" />
        <span />
        <span className="mt-1.5 size-2.5 rounded-full bg-[#C9A24B]" />
        <p className="text-[14px]">
          <span className="font-semibold">{r.deliveryPlace ?? "Delivery"}</span>{" "}
          <span className="text-[#F4F1EA]/50 tabular">{r.deliveryZip}</span>
        </p>
      </div>

      <p
        className={cn(
          "mt-3 flex items-center gap-2 text-[14px] font-medium",
          past ? "text-[#F4F1EA]/45" : "text-[#F4F1EA]",
        )}
      >
        <CalendarDays className="size-4 text-[#C9A24B]" /> Pickup {formatPickupDate(r.pickupDate)}
        {past && <span className="text-[12px]">· date passed</span>}
      </p>

      <div className="mt-4 border-t border-[#C9A24B]/15 pt-4">
        <p className="text-[15px] font-semibold">{r.contactName}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a
            href={`tel:${r.contactPhone}`}
            className="flex h-11 items-center justify-center gap-2 rounded-full bg-[#1B222E] text-[14px] font-semibold text-[#E8C979] transition-transform active:scale-95"
          >
            <Phone className="size-4" /> {formatPhone(r.contactPhone)}
          </a>
          <a
            href={`mailto:${r.contactEmail}?subject=${encodeURIComponent(`HaulDirect transport ${r.reference}`)}`}
            className="flex h-11 min-w-0 items-center justify-center gap-2 rounded-full bg-[#1B222E] px-3 text-[14px] font-semibold text-[#E8C979] transition-transform active:scale-95"
          >
            <Mail className="size-4 shrink-0" /> <span className="truncate">Email</span>
          </a>
        </div>
      </div>
    </li>
  );
}
