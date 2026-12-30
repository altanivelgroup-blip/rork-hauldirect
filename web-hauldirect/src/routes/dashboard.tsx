import { createFileRoute, Link } from "@tanstack/react-router";
import type { User } from "firebase/auth";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { AppearanceProvider } from "@/components/hd/appearance";
import { Card, Wordmark } from "@/components/hd/brand";
import { FleetDashboard, LanguageToggle } from "@/components/hd/fleet/dashboard";
import { parseWorkspaceView } from "@/components/hd/fleet/workspace";
import { OperatorBackdrop } from "@/components/hd/operator-shell";
import { getPublicConfig } from "@/lib/config.functions";
import { translate } from "@/lib/fleet-i18n";
import type { Lang } from "@/lib/fleet-i18n";
import { getOperatorAuth } from "@/lib/firebase-client";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/dashboard")({
  validateSearch: (search: Record<string, unknown>): { view?: import("@/components/hd/fleet/workspace").WorkspaceView; create?: boolean } => ({ view: parseWorkspaceView(search.view), create: search.create === true ? true : undefined }),
  loader: () => getPublicConfig(),
  head: (ctx) => ({
    meta: [...seo(ctx, { title: "Dispatch Dashboard · HaulDirect" }).meta, { name: "robots", content: "noindex" }],
  }),
  component: DashboardPage,
});

function DashboardPage() {
  const { firebase } = Route.useLoaderData();
  const { view, create } = Route.useSearch();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [lang, setLang] = useState<Lang>("en");

  useEffect(() => {
    const saved = localStorage.getItem("hd.lang");
    setLang(saved === "es" || (!saved && navigator.language.startsWith("es")) ? "es" : "en");
  }, []);
  const changeLang = (next: Lang) => {
    localStorage.setItem("hd.lang", next);
    setLang(next);
  };

  useEffect(() => {
    if (!firebase) {
      setUser(null);
      return;
    }
    let stop: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      const auth = await getOperatorAuth(firebase);
      const { onAuthStateChanged } = await import("firebase/auth");
      if (!cancelled) stop = onAuthStateChanged(auth, setUser);
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [firebase]);

  async function signOut() {
    if (!firebase) return;
    const { signOut: end } = await import("firebase/auth");
    await end(await getOperatorAuth(firebase));
  }

  return (
    <OperatorBackdrop>
      <div className="relative">
        {user ? (
          <AppearanceProvider key={user.uid} user={user}><FleetDashboard key={`${user.uid}:${view ?? "default"}:${create ? "create" : ""}`} user={user} initialView={view} initialCreate={create} lang={lang} onLang={changeLang} onSignOut={() => void signOut()} /></AppearanceProvider>
        ) : (
          <div className="grid min-h-dvh place-items-center px-5">
            {user === undefined ? (
              <Loader2 className="size-7 animate-spin text-hd-gold" />
            ) : (
              <Card className="w-full max-w-[400px] text-center">
                <Wordmark size="md" className="justify-center" />
                <h1 className="mt-5 text-[22px] font-bold">{translate(lang, "signInNeeded")}</h1>
                <Link to="/operator/sign-in" className="bg-gold mt-5 block rounded-full py-3.5 font-semibold text-[#0A0C10]">
                  {translate(lang, "ownerSignIn")}
                </Link>
                <Link to="/driver/sign-in" className="mt-3 block rounded-full border border-hd-gold/40 py-3.5 font-semibold text-hd-gold-hi">
                  {translate(lang, "driverSignIn")}
                </Link>
                <div className="mt-4 flex justify-center">
                  <LanguageToggle lang={lang} onChange={changeLang} />
                </div>
              </Card>
            )}
          </div>
        )}
      </div>
    </OperatorBackdrop>
  );
}
