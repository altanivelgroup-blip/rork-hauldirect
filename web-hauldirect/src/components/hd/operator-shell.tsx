import { Link } from "@tanstack/react-router";
import type { Auth, User } from "firebase/auth";
import { ArrowRight, CircleAlert, FlaskConical, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Badge, Card, Wordmark } from "@/components/hd/brand";
import { getOperatorAuth } from "@/lib/firebase-client";
import type { PublicConfig } from "@/lib/transport-request";
import { cn } from "@/lib/utils";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly reason?: string,
  ) {
    super(message);
  }
}

// Calls an operator endpoint with the signed-in user's Firebase ID token. The server decides access.
export async function operatorFetch<T>(user: User, path: string, init?: RequestInit): Promise<T> {
  const token = await user.getIdToken();
  const headers = new Headers(init?.headers);
  headers.set("authorization", `Bearer ${token}`);
  if (typeof init?.body === "string" && !headers.has("content-type")) headers.set("content-type", "application/json");
  const res = await fetch(path, { ...init, headers });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string; reason?: string };
  if (!res.ok) throw new ApiError(body.error ?? "Something went wrong. Try again.", res.status, body.code, body.reason);
  return body;
}

export type OperatorSession =
  | { status: "loading" }
  | { status: "signed-out"; auth: Auth; notice?: string }
  | { status: "checking"; auth: Auth; user: User }
  | { status: "operator"; auth: Auth; user: User; email: string }
  | { status: "not-operator"; auth: Auth; user: User; message: string }
  | { status: "error"; auth: Auth; user: User; message: string };

// Firebase tells us who is signed in; the server tells us whether that account is an operator.
export function useOperatorSession(firebase: PublicConfig["firebase"]) {
  const [session, setSession] = useState<OperatorSession>({ status: "loading" });
  // Why the server ended the last session, shown on the sign-in form after the sign-out it triggers.
  const notice = useRef<string | undefined>(undefined);

  const check = useCallback(async (auth: Auth, user: User) => {
    setSession({ status: "checking", auth, user });
    try {
      const me = await operatorFetch<{ email: string }>(user, "/api/operator/me");
      if (auth.currentUser?.uid !== user.uid) return;
      setSession({ status: "operator", auth, user, email: me.email });
    } catch (error) {
      if (auth.currentUser?.uid !== user.uid) return;
      if (error instanceof ApiError && error.status === 403) {
        setSession({ status: "not-operator", auth, user, message: error.message });
      } else if (error instanceof ApiError && error.status === 401) {
        notice.current = error.reason ? `${error.message} (${error.reason})` : error.message;
        const { signOut } = await import("firebase/auth");
        await signOut(auth);
        setSession({ status: "signed-out", auth, notice: notice.current });
      } else {
        setSession({
          status: "error",
          auth,
          user,
          message: error instanceof Error ? error.message : "Couldn't reach HaulDirect. Check your connection.",
        });
      }
    }
  }, []);

  useEffect(() => {
    if (!firebase) return;
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      const auth = await getOperatorAuth(firebase);
      const { onAuthStateChanged } = await import("firebase/auth");
      if (cancelled) return;
      unsubscribe = onAuthStateChanged(auth, (user) => {
        if (user) {
          notice.current = undefined;
          void check(auth, user);
        } else setSession({ status: "signed-out", auth, notice: notice.current });
      });
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [firebase, check]);

  const retry = useCallback(() => {
    if (session.status === "error") void check(session.auth, session.user);
  }, [session, check]);

  return { session, retry };
}

export function OperatorBackdrop({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-dvh overflow-hidden bg-[#0A0C10]">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(90%_100%_at_50%_0%,#0F1A2B_0%,transparent_70%)]" />
      {children}
    </div>
  );
}

export function SignInRoleSelector({ current }: { current: "operator" | "driver" }) {
  const roles = [
    { id: "operator", label: "Operator", to: "/operator/sign-in" },
    { id: "driver", label: "Driver", to: "/driver/sign-in" },
  ] as const;
  return (
    <nav aria-label="Choose sign-in role" className="grid grid-cols-2 gap-1 rounded-full border border-hd-gold/35 bg-[#141A24] p-1">
      {roles.map(({ id, label, to }) => (
        <Link
          key={id}
          to={to}
          aria-current={current === id ? "page" : undefined}
          className={cn(
            "flex min-h-11 items-center justify-center rounded-full px-3 text-[15px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-hd-gold-hi",
            current === id ? "bg-gold text-[#0A0C10]" : "text-hd-gold-hi hover:bg-[#1B222E]",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function AuthShell({ children }: { children: ReactNode }) {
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
          <p className="text-[12px] font-semibold tracking-[0.28em] text-hd-gold-hi">OPERATOR CONSOLE</p>
          <p className="mt-2 max-w-[18ch] text-[40px] font-bold leading-tight tracking-tight">
            Every request, the moment it lands.
          </p>
        </div>
      </div>
      <div className="relative flex flex-col px-5 pb-10 pt-[max(1.5rem,env(safe-area-inset-top))] sm:px-10">
        <div className="flex items-center justify-between gap-3">
          <Link to="/" aria-label="HaulDirect home">
            <Wordmark size="md" />
          </Link>
          <Link
            to="/"
            className="text-[13px] font-semibold text-[#C7CCD3]/70 underline-offset-4 hover:text-hd-gold-hi hover:underline"
          >
            Request a transport
          </Link>
        </div>
        <div className="my-auto w-full max-w-[420px] self-center py-10">
          <SignInRoleSelector current="operator" />
          <div className="mt-6">{children}</div>
        </div>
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
          ok ? "border-[#34C759]/50 text-[#34C759]" : "border-hd-gold-hi/50 text-hd-gold-hi",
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

export function NotConnected({ config }: { config: PublicConfig }) {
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
      <Card className="mt-6 divide-y divide-hd-gold/15 py-1">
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
        className="mt-6 inline-flex items-center gap-1.5 text-[14px] font-semibold text-hd-gold-hi underline-offset-4 hover:underline"
      >
        View the request form <ArrowRight className="size-4" />
      </Link>
    </AuthShell>
  );
}
