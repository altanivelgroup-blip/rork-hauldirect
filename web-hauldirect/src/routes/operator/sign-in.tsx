import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { CircleAlert, FlaskConical, KeyRound, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { GoldButton } from "@/components/hd/brand";
import { Field, TextInput } from "@/components/hd/fields";
import { AuthShell, NotConnected, OperatorBackdrop, useOperatorSession } from "@/components/hd/operator-shell";
import type { OperatorSession } from "@/components/hd/operator-shell";
import { getPublicConfig } from "@/lib/config.functions";
import { authErrorMessage } from "@/lib/firebase-client";
import { seo } from "@/lib/seo";
import type { PublicConfig } from "@/lib/transport-request";

// /operator/sign-in — the operator login's own address. Authorized operators go straight to the dashboard.
export const Route = createFileRoute("/operator/sign-in")({
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Operator Sign In · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: OperatorSignInPage,
});

function OperatorSignInPage() {
  const config = Route.useLoaderData();
  const { session, retry } = useOperatorSession(config.firebase);
  const navigate = useNavigate();

  useEffect(() => {
    if (session.status === "operator") void navigate({ to: "/operator", replace: true });
  }, [session.status, navigate]);

  if (!config.firebase) {
    return (
      <OperatorBackdrop>
        <NotConnected config={config} />
      </OperatorBackdrop>
    );
  }

  return (
    <OperatorBackdrop>
      <AuthShell>
        {session.status === "loading" || session.status === "checking" || session.status === "operator" ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center" aria-live="polite">
            <Loader2 className="size-7 animate-spin text-hd-gold" />
            <p className="text-[14px] text-[#F4F1EA]/60">
              {session.status === "loading" ? "Loading…" : "Checking operator access…"}
            </p>
          </div>
        ) : (
          <SignInForm session={session} config={config} onRetry={retry} />
        )}
        {(session.status === "signed-out" || session.status === "not-operator" || session.status === "error") && (
          <Link
            to="/driver/sign-in"
            className="mt-6 flex min-h-12 w-full items-center justify-center rounded-full border border-hd-gold/50 px-5 text-[15px] font-semibold text-hd-gold-hi transition-colors hover:border-hd-gold-hi"
          >
            Driver Sign In
          </Link>
        )}
      </AuthShell>
    </OperatorBackdrop>
  );
}

function SignInForm({
  session,
  config,
  onRetry,
}: {
  session: Extract<OperatorSession, { status: "signed-out" | "not-operator" | "error" }>;
  config: PublicConfig;
  onRetry: () => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(session.status === "signed-out" ? (session.notice ?? null) : null);
  const [busy, setBusy] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const auth = session.auth;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { signInWithEmailAndPassword } = await import("firebase/auth");
      await signInWithEmailAndPassword(auth, email.trim(), password);
      // The session hook now asks the server whether this account is an operator, then the page redirects.
    } catch (e) {
      setError(authErrorMessage(e));
      setBusy(false);
    }
  }

  async function switchAccount() {
    const { signOut } = await import("firebase/auth");
    await signOut(auth);
    setPassword("");
    setBusy(false);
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

  if (session.status === "not-operator" || session.status === "error") {
    const notOperator = session.status === "not-operator";
    return (
      <div className="animate-rise">
        <p className="text-[12px] font-semibold tracking-[0.28em] text-hd-gold-hi">OPERATOR CONSOLE</p>
        <h1 className="mt-3 text-[30px] font-bold tracking-tight">
          {notOperator ? "No operator access" : "Couldn't check access"}
        </h1>
        <p role="alert" className="mt-3 flex items-start gap-2 text-[15px] text-[#F4F1EA]/70">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#E5484D]" /> {session.message}
        </p>
        {notOperator && (
          <p className="mt-2 text-[14px] text-[#F4F1EA]/50">Ask the HaulDirect owner to add this email to the operator list.</p>
        )}
        <div className="mt-6 flex flex-col gap-3">
          {!notOperator && (
            <GoldButton type="button" onClick={onRetry}>
              <RefreshCw className="size-5" /> Try again
            </GoldButton>
          )}
          <button
            type="button"
            onClick={() => void switchAccount()}
            className="h-12 rounded-full border border-hd-gold/50 text-[15px] font-semibold text-hd-gold-hi transition-transform active:scale-[0.97]"
          >
            Sign in with another account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-rise">
      <p className="text-[12px] font-semibold tracking-[0.28em] text-hd-gold-hi">OPERATOR CONSOLE</p>
      <h1 className="mt-3 text-[32px] font-bold tracking-tight">Operator Sign In</h1>
      <p className="mt-1.5 text-[15px] text-[#F4F1EA]/60">Transport requests from your QR code land here.</p>
      {config.mode === "demo" && (
        <div className="mt-5 flex gap-2.5 rounded-[14px] border border-dashed border-hd-gold-hi/50 p-3 text-[13px] text-[#F4F1EA]/65">
          <FlaskConical className="mt-0.5 size-4 shrink-0 text-hd-gold-hi" />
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
    </div>
  );
}
