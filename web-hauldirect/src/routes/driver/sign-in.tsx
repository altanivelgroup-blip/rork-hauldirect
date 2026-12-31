import { createFileRoute, Link } from "@tanstack/react-router";
import type { Auth, User } from "firebase/auth";
import { CircleAlert, KeyRound, Loader2, LogOut, Truck } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { GoldButton, Wordmark } from "@/components/hd/brand";
import { LockedCard, UnlockedCard } from "@/components/hd/card-wallet";
import { Field, TextInput } from "@/components/hd/fields";
import { ApiError, operatorFetch, SignInRoleSelector } from "@/components/hd/operator-shell";
import type { CardWallet } from "@/lib/billing";
import { cardGradient, cardTheme } from "@/lib/card-theme";
import { getPublicConfig } from "@/lib/config.functions";
import { authErrorMessage, getOperatorAuth } from "@/lib/firebase-client";
import { seo } from "@/lib/seo";
import type { PublicConfig } from "@/lib/transport-request";

export const Route = createFileRoute("/driver/sign-in")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Driver Sign In · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: DriverSignInPage,
});

type WalletSession =
  | { status: "loading" | "unavailable" }
  | { status: "signed-out"; auth: Auth }
  | { status: "checking"; auth: Auth }
  | { status: "ready"; auth: Auth; user: User; wallet: CardWallet }
  | { status: "denied" | "error"; auth?: Auth; message: string };

// Wallet authorization is server-side, independent of the existing driver-only route gate.
// Both an approved owner and an active driver may display the carrier card, but only their
// existing role-specific destination is offered. No change to driver load permissions.
function useWalletSession(firebase: PublicConfig["firebase"]) {
  const [session, setSession] = useState<WalletSession>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!firebase) { setSession({ status: "unavailable" }); return; }
    let cancelled = false;
    let generation = 0;
    let stop: (() => void) | undefined;
    setSession({ status: "loading" });
    void (async () => {
      try {
        const auth = await getOperatorAuth(firebase);
        const { onAuthStateChanged } = await import("firebase/auth");
        if (cancelled) return;
        stop = onAuthStateChanged(auth, (user) => {
          const current = ++generation;
          if (!user) { setSession({ status: "signed-out", auth }); return; }
          setSession({ status: "checking", auth });
          void (async () => {
            try {
              const wallet = await operatorFetch<CardWallet>(user, "/api/fleet/card", { cache: "no-store" });
              if (cancelled || current !== generation || auth.currentUser?.uid !== user.uid) return;
              setSession({ status: "ready", auth, user, wallet });
            } catch (error) {
              if (cancelled || current !== generation || auth.currentUser?.uid !== user.uid) return;
              if (error instanceof ApiError && error.status === 401) {
                setSession({ status: "denied", auth, message: "Your session expired. Sign in again." });
              } else {
                setSession({ status: error instanceof ApiError && error.status === 403 ? "denied" : "error", auth, message: error instanceof Error ? error.message : "Couldn't reach HaulDirect." });
              }
            }
          })();
        });
      } catch (error) {
        if (!cancelled) setSession({ status: "error", message: "Couldn't connect to sign-in. Try again." });
      }
    })();
    return () => { cancelled = true; stop?.(); };
  }, [firebase, attempt]);
  return { session, retry: () => { setSession({ status: "loading" }); setAttempt((n) => n + 1); } };
}

function DriverSignInPage() {
  const config = Route.useLoaderData();
  const { session, retry } = useWalletSession(config.firebase);
  const [signOutError, setSignOutError] = useState("");
  async function endSession(auth: Auth) {
    setSignOutError("");
    try {
      const { signOut } = await import("firebase/auth");
      await signOut(auth);
    } catch { setSignOutError("Couldn't sign out. Try again."); }
  }

  const ready = session.status === "ready";
  const accent = ready ? session.wallet.card?.cardAccent : undefined;
  const palette = cardTheme(accent);

  return (
    <main className="grid min-h-dvh bg-[#0A0C10] text-[#F4F1EA] lg:grid-cols-[1fr_480px]">
      <div className="relative hidden overflow-hidden lg:block">
        <div className="sticky top-0 h-dvh">
          <img src="/images/escalade-featured.webp" alt="Black Cadillac Escalade at dusk" className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-r from-transparent to-[#0A0C10]" />
          <p className="absolute bottom-10 left-10 max-w-[14ch] text-[40px] font-bold leading-tight">Your loads. Nothing else.</p>
        </div>
      </div>
      <div className="flex flex-col px-5 pb-8 pt-[max(1.5rem,env(safe-area-inset-top))] sm:px-10">
        <Wordmark size="md" />
        <div className={`mx-auto flex w-full max-w-[420px] flex-col gap-6 ${ready ? "mt-7" : "mt-[clamp(1.75rem,6vh,4rem)]"}`}>
          {!ready && <SignInRoleSelector current="driver" />}
          {ready ? (
            <div>
              <p className="text-[12px] font-semibold tracking-[0.24em]" style={{ color: palette.light }}>{session.wallet.role === "owner" ? "CARRIER OWNER" : "DRIVER"}</p>
              <h1 className="mt-2 text-[28px] font-bold">Welcome{session.wallet.name ? `, ${session.wallet.name.split(" ")[0]}` : " back"}</h1>
              <p className="mt-1 break-all text-sm text-[#C7CCD3]">Signed in as {session.user.email}</p>
              <Link to={session.wallet.role === "owner" ? "/dashboard" : "/driver"} className="mt-4 flex min-h-12 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold text-[#0A0C10]" style={{ background: cardGradient(accent) }}>
                <Truck className="size-5" /> {session.wallet.role === "owner" ? "Open fleet dashboard" : "My loads"}
              </Link>
              <button type="button" onClick={() => void endSession(session.auth)} className="mt-3 flex items-center gap-2 text-[13px] text-[#C7CCD3]/80"><LogOut className="size-4" /> Sign out</button>
            </div>
          ) : session.status === "denied" || session.status === "error" ? (
            <div>
              <h1 className="text-[27px] font-bold">{session.status === "denied" ? "No carrier access" : "Couldn't check access"}</h1>
              <p role="alert" className="mt-3 flex items-start gap-2 text-[14px] text-[#F4F1EA]/70"><CircleAlert className="mt-0.5 size-4 shrink-0 text-[#E5484D]" />{session.message}</p>
              {session.status === "error" && <GoldButton type="button" onClick={retry} className="mt-4">Try again</GoldButton>}
              {session.auth && <button type="button" onClick={() => void endSession(session.auth!)} className="mt-3 h-12 w-full rounded-full border border-hd-gold/50 text-[14px] font-semibold text-hd-gold-hi">Sign in with another account</button>}
            </div>
          ) : config.firebase && (session.status === "loading" || session.status === "checking") ? (
            <div className="flex flex-col items-center gap-3 py-14" aria-live="polite"><Loader2 className="size-7 animate-spin text-hd-gold" /><p className="text-[14px] text-[#F4F1EA]/60">Checking access…</p></div>
          ) : (
            <SignInForm auth={session.status === "signed-out" ? session.auth : undefined} />
          )}
          {signOutError && <p role="alert" className="text-[13px] text-[#E5484D]">{signOutError}</p>}
          {ready ? <UnlockedCard key={session.user.uid} wallet={session.wallet} /> : <LockedCard connected={Boolean(config.firebase)} />}
        </div>
      </div>
    </main>
  );
}

function SignInForm({ auth }: { auth?: Auth }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!auth || busy) return;
    setError(null);
    setBusy(true);
    try {
      const { signInWithEmailAndPassword } = await import("firebase/auth");
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (e) {
      setError(authErrorMessage(e, "driver"));
      setBusy(false);
    }
  }
  return (
    <div>
      <p className="text-[12px] font-semibold tracking-[0.28em] text-hd-gold-hi">DRIVER</p>
      <h1 className="mt-3 text-[32px] font-bold">Driver Sign In</h1>
      <p className="mt-1.5 text-[14px] text-[#F4F1EA]/60">Offers, assigned transports and your company card.</p>
      {!auth && <p className="mt-3 text-[13px] text-[#F4F1EA]/60" role="status">Sign-in isn't connected in this deployment.</p>}
      <form onSubmit={submit} className="mt-5 flex flex-col gap-3">
        <Field id="email" label="Email"><TextInput id="email" type="email" autoComplete="username" required disabled={!auth} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field id="password" label="Password"><TextInput id="password" type="password" autoComplete="current-password" required disabled={!auth} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {error && <p role="alert" className="flex items-start gap-2 text-[14px] text-[#E5484D]"><KeyRound className="mt-0.5 size-4 shrink-0" />{error}</p>}
        <GoldButton type="submit" loading={busy} disabled={!auth}>Sign In</GoldButton>
      </form>
    </div>
  );
}
