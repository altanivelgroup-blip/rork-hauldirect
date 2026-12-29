import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { Auth, User } from "firebase/auth";
import {
  ArrowRight,
  CalendarDays,
  Car,
  Check,
  CircleAlert,
  Database,
  FlaskConical,
  Inbox,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { AppearanceProvider } from "@/components/hd/appearance";
import { Badge, Card } from "@/components/hd/brand";
import { OperatorBar } from "@/components/hd/operator-chrome";
import {
  ApiError,
  NotConnected,
  OperatorBackdrop,
  operatorFetch,
  useOperatorSession,
} from "@/components/hd/operator-shell";
import { BuilderPreviewEntry } from "@/components/hd/fleet/builder-preview-entry";
import { getPublicConfig } from "@/lib/config.functions";
import { seo } from "@/lib/seo";
import { formatPhone, formatPickupDate, isoDate } from "@/lib/transport-request";
import type { DecisionResponse, RequestDecision, TransportRequestRecord } from "@/lib/transport-request";
import { cn } from "@/lib/utils";

// /operator — the operator dashboard. Signed-out visitors and non-operators are sent to /operator/sign-in.
// Every request row comes from the server, which checks the operator's token and allowlist first.
export const Route = createFileRoute("/operator/")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Operator Dashboard · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: OperatorDashboardPage,
});

function OperatorDashboardPage() {
  const config = Route.useLoaderData();
  const { session } = useOperatorSession(config.firebase);
  const navigate = useNavigate();

  const leave = session.status === "signed-out" || session.status === "not-operator" || session.status === "error";
  useEffect(() => {
    if (leave) void navigate({ to: "/operator/sign-in", replace: true });
  }, [leave, navigate]);

  if (!config.firebase) {
    if (config.builderPreview) return <BuilderPreviewEntry config={config}/>;
    return (
      <OperatorBackdrop>
        <NotConnected config={config} />
      </OperatorBackdrop>
    );
  }

  return (
    <OperatorBackdrop>
      {session.status === "operator" ? (
        <AppearanceProvider key={session.user.uid} user={session.user}><Dashboard auth={session.auth} user={session.user} email={session.email} /></AppearanceProvider>
      ) : (
        <div className="grid min-h-dvh place-items-center" aria-live="polite">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="size-7 animate-spin text-hd-gold" />
            <p className="text-[14px] text-[#F4F1EA]/55">Opening the operator console…</p>
          </div>
        </div>
      )}
    </OperatorBackdrop>
  );
}

type ListResponse = { mode: "live" | "demo"; operator: string; requests: TransportRequestRecord[] };
type Filter = "new" | "confirmed" | "declined" | "all";

function Dashboard({ auth, user, email }: { auth: Auth; user: User; email: string }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("new");
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ["operator-requests", user.uid] as const, [user.uid]);

  const query = useQuery({
    queryKey,
    refetchInterval: 60_000,
    retry: (count, error) => !(error instanceof ApiError && (error.status === 401 || error.status === 403)) && count < 2,
    queryFn: () => operatorFetch<ListResponse>(user, "/api/requests"),
  });

  const decide = useMutation({
    mutationFn: ({ id, status }: { id: string; status: RequestDecision }) =>
      operatorFetch<Extract<DecisionResponse, { ok: true }>>(user, "/api/request-status", {
        method: "POST",
        body: JSON.stringify({ id, status }),
      }),
    onSuccess: (result) => {
      queryClient.setQueryData<ListResponse>(queryKey, (old) =>
        old
          ? {
              ...old,
              requests: old.requests.map((r) =>
                r.id === result.id
                  ? { ...r, status: result.status, decidedAt: result.decidedAt, decidedBy: result.decidedBy }
                  : r,
              ),
            }
          : old,
      );
      const r = query.data?.requests.find((x) => x.id === result.id);
      toast.success(`${r?.reference ?? "Request"} ${result.status}`);
    },
    onError: (error) => {
      toast.error(error.message);
      void query.refetch();
    },
  });

  async function signOut() {
    const { signOut: firebaseSignOut } = await import("firebase/auth");
    await firebaseSignOut(auth);
  }

  const today = isoDate(new Date());
  const weekAhead = isoDate(new Date(Date.now() + 7 * 24 * 3600 * 1000));
  const requests = useMemo(() => query.data?.requests ?? [], [query.data]);

  const counts = useMemo(
    () => ({
      new: requests.filter((r) => r.status === "new").length,
      confirmed: requests.filter((r) => r.status === "confirmed").length,
      declined: requests.filter((r) => r.status === "declined").length,
      all: requests.length,
    }),
    [requests],
  );

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (filter !== "all" && r.status !== filter) return false;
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
  }, [requests, search, filter]);

  const pickupsSoon = requests.filter(
    (r) => r.status !== "declined" && r.pickupDate >= today && r.pickupDate <= weekAhead,
  ).length;

  const loading = query.isPending;

  return (
    <div className="relative mx-auto w-full max-w-[1180px] px-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6 lg:px-8">
      <OperatorBar email={email} active="requests" onSignOut={() => void signOut()} />

      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[12px] font-semibold tracking-[0.28em] text-hd-gold-hi">OPERATOR CONSOLE</p>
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
            className="grid size-10 place-items-center rounded-full border border-hd-gold/30 bg-[#141A24] text-hd-gold-hi transition-transform active:scale-95"
          >
            <RefreshCw className={cn("size-4", query.isFetching && "animate-spin")} />
          </button>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-3 gap-3">
        <Stat label="Awaiting decision" value={counts.new} loading={loading} accent />
        <Stat label="Confirmed" value={counts.confirmed} loading={loading} />
        <Stat label="Pickups ≤ 7 days" value={pickupsSoon} loading={loading} />
      </div>

      <div className="sticky top-0 z-20 -mx-4 mt-6 bg-[#0A0C10]/85 px-4 py-3 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-hd-gold" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, vehicle, VIN, ZIP or reference"
            className="h-12 w-full rounded-full border border-hd-gold/20 bg-[#141A24] pl-11 pr-4 text-[16px] outline-none placeholder:text-[#F4F1EA]/35 focus:border-hd-gold"
          />
        </div>
        <div className="mt-3 flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]" role="tablist">
          {(
            [
              ["new", "New"],
              ["confirmed", "Confirmed"],
              ["declined", "Declined"],
              ["all", "All"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              onClick={() => setFilter(id)}
              className={cn(
                "flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-semibold transition-colors",
                filter === id
                  ? "bg-gold border-transparent text-[#0A0C10]"
                  : "border-hd-gold/25 bg-[#141A24] text-[#F4F1EA]/70",
              )}
            >
              {label}
              {!loading && (
                <span className={cn("tabular text-[12px]", filter === id ? "text-[#0A0C10]/70" : "text-[#F4F1EA]/40")}>
                  {counts[id]}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[300px] animate-pulse rounded-[18px] border border-hd-gold/15 bg-[#141A24]" />
          ))}
        </div>
      ) : query.isError ? (
        <Card className="mt-6 text-center">
          <CircleAlert className="mx-auto size-7 text-[#E5484D]" />
          <p className="mt-2 text-[16px] font-semibold">Couldn&apos;t load requests</p>
          <p className="mt-1 text-[14px] text-[#F4F1EA]/60">{query.error.message}</p>
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="mt-4 rounded-full border border-hd-gold/50 px-5 py-2.5 text-[14px] font-semibold text-hd-gold-hi"
          >
            Try again
          </button>
        </Card>
      ) : visible.length === 0 ? (
        <EmptyState demo={query.data.mode === "demo"} total={requests.length} filter={filter} searching={search.trim() !== ""} />
      ) : (
        <ul className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((r, i) => (
            <RequestCard
              key={r.id}
              request={r}
              today={today}
              index={i}
              live={query.data.mode === "live"}
              pending={decide.isPending && decide.variables?.id === r.id ? decide.variables.status : null}
              onDecide={(status) => decide.mutate({ id: r.id, status })}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function Stat({ label, value, loading, accent }: { label: string; value: number; loading: boolean; accent?: boolean }) {
  return (
    <div className="rounded-[18px] border border-hd-gold/25 bg-[#141A24] p-3.5 sm:p-5">
      <p className="text-[11px] font-semibold leading-tight tracking-wide text-[#C7CCD3]/60 sm:text-[12px]">{label}</p>
      <p className={cn("mt-1.5 text-[28px] font-bold leading-none tabular sm:text-[36px]", accent && "text-gold")}>
        {loading ? "–" : value}
      </p>
    </div>
  );
}

function EmptyState({
  demo,
  total,
  filter,
  searching,
}: {
  demo: boolean;
  total: number;
  filter: Filter;
  searching: boolean;
}) {
  const title =
    total === 0
      ? "No requests yet"
      : searching
        ? "No matching requests"
        : filter === "new"
          ? "You're all caught up"
          : filter === "confirmed"
            ? "No confirmed requests"
            : filter === "declined"
              ? "No declined requests"
              : "No requests";
  const detail =
    total === 0
      ? demo
        ? "Firestore isn't connected yet, so public requests are demo-only and won't appear here."
        : "When a customer scans your QR code and sends a request, it appears here."
      : searching
        ? "Try another search."
        : filter === "new"
          ? "Every request has a decision. New ones appear here automatically."
          : "Requests move here once an operator decides on them.";
  return (
    <div className="mt-10 flex flex-col items-center text-center">
      <div className="grid size-16 place-items-center rounded-full border border-hd-gold/40 bg-[#141A24]">
        <Inbox className="size-7 text-hd-gold" />
      </div>
      <p className="mt-4 text-[18px] font-semibold">{title}</p>
      <p className="mt-1 max-w-[40ch] text-[14px] text-[#F4F1EA]/55">{detail}</p>
      {total === 0 && (
        <Link
          to="/"
          className="mt-5 inline-flex items-center gap-1.5 text-[14px] font-semibold text-hd-gold-hi underline-offset-4 hover:underline"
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

function statusTone(status: string): "gold" | "success" | "danger" | "silver" {
  if (status === "new") return "gold";
  if (status === "confirmed") return "success";
  if (status === "declined") return "danger";
  return "silver";
}

function RequestCard({
  request: r,
  today,
  index,
  live,
  pending,
  onDecide,
}: {
  request: TransportRequestRecord;
  today: string;
  index: number;
  live: boolean;
  pending: RequestDecision | null;
  onDecide: (status: RequestDecision) => void;
}) {
  const past = r.pickupDate < today;
  // Declining needs a second tap within a few seconds, so a stray tap can't turn a customer away.
  const [armDecline, setArmDecline] = useState(false);
  const disarm = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (disarm.current) clearTimeout(disarm.current);
  }, []);

  function onDecline() {
    if (!armDecline) {
      setArmDecline(true);
      disarm.current = setTimeout(() => setArmDecline(false), 3500);
      return;
    }
    if (disarm.current) clearTimeout(disarm.current);
    setArmDecline(false);
    onDecide("declined");
  }

  const busy = pending !== null;

  return (
    <li
      className={cn(
        "animate-rise flex flex-col rounded-[18px] border bg-[#141A24] p-5 shadow-[0_18px_40px_-24px_rgba(0,0,0,0.9)]",
        r.status === "new" ? "border-hd-gold/40" : "border-hd-gold/15",
      )}
      style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[13px] font-semibold tracking-[0.1em] text-hd-gold-hi">{r.reference}</span>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-[#F4F1EA]/45">{relativeTime(r.createdAt)}</span>
          <Badge tone={statusTone(r.status)}>{r.status.toUpperCase()}</Badge>
        </div>
      </div>

      <div className="mt-3 flex items-start gap-3">
        <Car className="mt-1 size-5 shrink-0 text-hd-gold" />
        <div className="min-w-0">
          <p className="text-[19px] font-semibold leading-tight">
            {r.vehicleYear} {r.vehicleMake} {r.vehicleModel}
          </p>
          {r.vin && <p className="mt-0.5 truncate font-mono text-[12px] text-[#F4F1EA]/45">VIN {r.vin}</p>}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-[14px_1fr] gap-x-3 rounded-[14px] bg-[#1B222E] p-3.5">
        <span className="mt-1.5 size-2.5 rounded-full border-2 border-hd-gold" />
        <p className="text-[14px]">
          <span className="font-semibold">{r.pickupPlace ?? "Pickup"}</span>{" "}
          <span className="text-[#F4F1EA]/50 tabular">{r.pickupZip}</span>
        </p>
        <span className="mx-auto my-1 h-4 w-px bg-gradient-to-b from-hd-gold to-hd-gold/20" />
        <span />
        <span className="mt-1.5 size-2.5 rounded-full bg-hd-gold" />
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
        <CalendarDays className="size-4 text-hd-gold" /> Pickup {formatPickupDate(r.pickupDate)}
        {past && <span className="text-[12px]">· date passed</span>}
      </p>

      <div className="mt-4 border-t border-hd-gold/15 pt-4">
        <p className="text-[15px] font-semibold">{r.contactName}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a
            href={`tel:${r.contactPhone}`}
            className="flex h-11 items-center justify-center gap-2 rounded-full bg-[#1B222E] text-[14px] font-semibold text-hd-gold-hi transition-transform active:scale-95"
          >
            <Phone className="size-4" /> {formatPhone(r.contactPhone)}
          </a>
          <a
            href={`mailto:${r.contactEmail}?subject=${encodeURIComponent(`HaulDirect transport ${r.reference}`)}`}
            className="flex h-11 min-w-0 items-center justify-center gap-2 rounded-full bg-[#1B222E] px-3 text-[14px] font-semibold text-hd-gold-hi transition-transform active:scale-95"
          >
            <Mail className="size-4 shrink-0" /> <span className="truncate">Email</span>
          </a>
        </div>
      </div>

      <div className="mt-4">
        {r.status === "new" ? (
          <div className="grid grid-cols-[1fr_1.4fr] gap-2">
            <button
              type="button"
              disabled={busy || !live}
              onClick={onDecline}
              aria-label={armDecline ? `Tap again to decline ${r.reference}` : `Decline ${r.reference}`}
              className={cn(
                "flex h-12 items-center justify-center gap-1.5 rounded-full border text-[15px] font-semibold transition-all active:scale-[0.97] disabled:opacity-50",
                armDecline
                  ? "border-transparent bg-[#E5484D] text-[#F4F1EA]"
                  : "border-[#E5484D]/50 bg-transparent text-[#E5484D]",
              )}
            >
              {pending === "declined" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <>
                  <X className="size-4" /> {armDecline ? "Tap to decline" : "Decline"}
                </>
              )}
            </button>
            <button
              type="button"
              disabled={busy || !live}
              onClick={() => onDecide("confirmed")}
              aria-label={`Confirm ${r.reference}`}
              className="bg-gold flex h-12 items-center justify-center gap-1.5 rounded-full text-[15px] font-semibold text-[#0A0C10] shadow-[0_10px_30px_-12px_color-mix(in_srgb,var(--hd-gold)_60%,transparent)] transition-transform active:scale-[0.97] disabled:opacity-50"
            >
              {pending === "confirmed" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <>
                  <Check className="size-4" /> Confirm
                </>
              )}
            </button>
          </div>
        ) : (
          <div>
            {r.decidedBy && (
              <p className="text-[12px] text-[#F4F1EA]/45">
                {r.status === "confirmed" ? "Confirmed" : "Declined"} by {r.decidedBy}
                {r.decidedAt ? ` · ${relativeTime(r.decidedAt)}` : ""}
              </p>
            )}
            {r.status === "confirmed" && (
              <Link
                to="/operator/jobs/$id"
                params={{ id: r.id }}
                className="mt-3 flex h-11 items-center justify-center rounded-full border border-hd-gold/40 text-[14px] font-semibold text-hd-gold-hi"
              >
                Dispatch
              </Link>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
