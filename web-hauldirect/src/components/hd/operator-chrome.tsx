import { Link, useNavigate } from "@tanstack/react-router";
import { CalendarDays, LayoutDashboard, Loader2, LogOut, Truck, Users } from "lucide-react";
import { createContext, useContext, useEffect, useState } from "react";
import { WorkspaceNav } from "@/components/hd/fleet/workspace";
import type { OperatorSection } from "@/components/hd/fleet/workspace";
import type { Lang } from "@/lib/fleet-i18n";
import type { ReactNode } from "react";

import { AppearanceButton, AppearanceProvider } from "@/components/hd/appearance";
import { Wordmark } from "@/components/hd/brand";
import { OperatorBackdrop, useOperatorSession } from "@/components/hd/operator-shell";
import type { OperatorSession } from "@/components/hd/operator-shell";
import type { PublicConfig } from "@/lib/transport-request";
import { cn } from "@/lib/utils";

const OperatorLanguage = createContext<Lang>("en");
export function useOperatorLanguage() { return useContext(OperatorLanguage); }

function OperatorLanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>("en");
  useEffect(() => {
    const sync = () => {
      const saved = localStorage.getItem("hd.lang");
      setLang(saved === "es" || (!saved && navigator.language.startsWith("es")) ? "es" : "en");
    };
    sync();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  return <OperatorLanguage.Provider value={lang}>{children}</OperatorLanguage.Provider>;
}

export function OperatorGate({
  firebase,
  children,
}: {
  firebase: PublicConfig["firebase"];
  children: (session: Extract<OperatorSession, { status: "operator" }>) => ReactNode;
}) {
  const { session } = useOperatorSession(firebase);
  const navigate = useNavigate();
  const leave = session.status === "signed-out" || session.status === "not-operator" || session.status === "error";
  useEffect(() => {
    if (!firebase || leave) void navigate({ to: "/operator/sign-in", replace: true });
  }, [firebase, leave, navigate]);
  if (!firebase || session.status !== "operator") {
    return (
      <OperatorBackdrop>
        <div className="grid min-h-dvh place-items-center">
          <Loader2 className="size-7 animate-spin text-hd-gold" />
        </div>
      </OperatorBackdrop>
    );
  }
  return <OperatorLanguageProvider><AppearanceProvider key={session.user.uid} user={session.user}>{children(session)}</AppearanceProvider></OperatorLanguageProvider>;
}

export function OperatorBar({
  email,
  onSignOut,
  active,
  compact = false,
  lang = "en",
}: {
  email: string;
  onSignOut: () => void;
  active: OperatorSection;
  compact?: boolean;
  lang?: Lang;
}) {
  const es = lang === "es";
  const links = [
    { id: "requests" as const, to: "/operator" as const, label: es ? "Solicitudes" : "Requests", icon: Truck },
    { id: "schedule" as const, to: "/operator/schedule" as const, label: es ? "Agenda" : "Schedule", icon: CalendarDays },
    { id: "drivers" as const, to: "/operator/drivers" as const, label: es ? "Conductores" : "Drivers", icon: Users },
    { id: "dashboard" as const, to: "/dashboard" as const, label: es ? "Panel" : "Dashboard", icon: LayoutDashboard },
  ];
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 py-2">
      <Link to={compact ? "/dashboard" : "/"} className={compact ? "lg:hidden" : undefined} aria-label={compact ? (es ? "Despacho HaulDirect" : "HaulDirect Dispatch") : (es ? "Formulario de solicitud HaulDirect" : "HaulDirect request form")}>
        <Wordmark size="sm" />
      </Link>
      {!compact && <nav className="order-3 flex w-full items-center gap-1 rounded-full border border-hd-gold/25 bg-[#141A24] p-1 sm:order-none sm:w-auto">
        {links.map((link) => {
          const Icon = link.icon;
          const on = link.id === active;
          return (
            <Link
              key={link.id}
              to={link.to}
              className={cn(
                "flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-semibold sm:flex-none",
                on ? "bg-gold text-[#0A0C10]" : "text-[#F4F1EA]/70",
              )}
            >
              <Icon className="size-3.5" /> {link.label}
            </Link>
          );
        })}
      </nav>}
      <div className="ml-auto flex items-center gap-2">
        <AppearanceButton lang={lang} />
        <span className="hidden max-w-[180px] truncate text-[13px] text-[#F4F1EA]/55 lg:block">{email}</span>
        <button
          type="button"
          onClick={onSignOut}
          aria-label={es ? "Cerrar sesión" : "Sign out"}
          className="flex h-10 items-center gap-2 rounded-full border border-hd-gold/30 bg-[#141A24] px-3.5 text-[13px] font-semibold text-[#C7CCD3] active:scale-95"
        >
          <LogOut className="size-4" /> <span className="hidden sm:inline">{es ? "Cerrar sesión" : "Sign out"}</span>
        </button>
      </div>
    </header>
  );
}

export function OperatorWorkspace({ email, onSignOut, active, children }: { email: string; onSignOut: () => void; active: OperatorSection; children: ReactNode }) {
  const lang = useOperatorLanguage();
  return <div className="relative min-h-dvh lg:h-dvh lg:overflow-hidden lg:grid lg:grid-cols-[252px_minmax(0,1fr)] lg:items-start">
    <WorkspaceNav view={active} owner lang={lang} name={email.split("@")[0]} onSignOut={onSignOut} />
    <div className="min-w-0 px-4 pb-16 pt-4 sm:px-6 lg:h-dvh lg:overflow-y-auto">
      <OperatorBar email={email} active={active} onSignOut={onSignOut} lang={lang} compact />
      <main className="min-w-0">{children}</main>
    </div>
  </div>;
}
