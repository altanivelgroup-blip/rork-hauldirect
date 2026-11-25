import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { CircleAlert, KeyRound, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { GoldButton, Wordmark } from "@/components/hd/brand";
import { Field, TextInput } from "@/components/hd/fields";
import { useDriverSession } from "@/components/hd/driver-shell";
import type { DriverSession } from "@/components/hd/driver-shell";
import { getPublicConfig } from "@/lib/config.functions";
import { authErrorMessage } from "@/lib/firebase-client";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/driver/sign-in")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Driver Sign In · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: DriverSignInPage,
});

function DriverSignInPage() {
  const config = Route.useLoaderData();
  const { session, retry } = useDriverSession(config.firebase);
  const navigate = useNavigate();
  useEffect(() => {
    if (session.status === "driver") void navigate({ to: "/driver", replace: true });
  }, [session.status, navigate]);

  if (!config.firebase) {
    return (
      <main className="grid min-h-dvh place-items-center bg-[#0A0C10] px-6 text-center text-[#F4F1EA]">
        <p>Driver sign-in isn't connected yet.</p>
      </main>
    );
  }

  return (
    <main className="grid min-h-dvh bg-[#0A0C10] text-[#F4F1EA] lg:grid-cols-[1fr_480px]">
      <div className="relative hidden overflow-hidden lg:block">
        <img src="/images/escalade-featured.webp" alt="Black Cadillac Escalade at dusk" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-transparent to-[#0A0C10]" />
        <p className="absolute bottom-10 left-10 max-w-[14ch] text-[40px] font-bold leading-tight">Your loads. Nothing else.</p>
      </div>
      <div className="flex flex-col px-5 pb-10 pt-[max(1.5rem,env(safe-area-inset-top))] sm:px-10">
        <Wordmark size="md" />
        <div className="my-auto w-full max-w-[420px] self-center py-10">
          {session.status === "loading" || session.status === "checking" || session.status === "driver" ? (
            <div className="flex flex-col items-center gap-3 py-10">
              <Loader2 className="size-7 animate-spin text-[#C9A24B]" />
              <p className="text-[14px] text-[#F4F1EA]/60">Checking driver access…</p>
            </div>
          ) : (
            <SignInForm session={session} onRetry={retry} />
          )}
        </div>
      </div>
    </main>
  );
}

function SignInForm({
  session,
  onRetry,
}: {
  session: Extract<DriverSession, { status: "signed-out" | "not-driver" | "error" }>;
  onRetry: () => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const auth = session.auth;

  async function submit(event: FormEvent) {
    event.preventDefault();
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

  if (session.status === "not-driver" || session.status === "error") {
    return (
      <div>
        <p className="text-[12px] font-semibold tracking-[0.28em] text-[#E8C979]">DRIVER</p>
        <h1 className="mt-3 text-[30px] font-bold">{session.status === "not-driver" ? "No driver access" : "Couldn't check access"}</h1>
        <p role="alert" className="mt-3 flex items-start gap-2 text-[15px] text-[#F4F1EA]/70">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#E5484D]" /> {session.message}
        </p>
        <div className="mt-6 flex flex-col gap-3">
          {session.status === "error" && (
            <GoldButton type="button" onClick={onRetry}>
              <RefreshCw className="size-5" /> Try again
            </GoldButton>
          )}
          <button
            type="button"
            onClick={() => void import("firebase/auth").then(({ signOut }) => signOut(auth))}
            className="h-12 rounded-full border border-[#C9A24B]/50 text-[15px] font-semibold text-[#E8C979]"
          >
            Sign in with another account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <p className="text-[12px] font-semibold tracking-[0.28em] text-[#E8C979]">DRIVER</p>
      <h1 className="mt-3 text-[32px] font-bold">Driver Sign In</h1>
      <p className="mt-1.5 text-[15px] text-[#F4F1EA]/60">Offers and assigned transports only. No customer inbox.</p>
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
        <Field id="email" label="Email">
          <TextInput id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field id="password" label="Password">
          <TextInput id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="flex items-start gap-2 text-[14px] text-[#E5484D]">
            <KeyRound className="mt-0.5 size-4 shrink-0" /> {error}
          </p>
        )}
        <GoldButton type="submit" loading={busy}>
          Sign In
        </GoldButton>
      </form>
    </div>
  );
}
