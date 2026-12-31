import { Link, useNavigate } from "@tanstack/react-router";
import type { Auth, User } from "firebase/auth";
import { CalendarDays, ClipboardList, House, Loader2, Truck, UserRound } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { AppearanceProvider } from "@/components/hd/appearance";
import { Wordmark } from "@/components/hd/brand";
import { operatorFetch } from "@/components/hd/operator-shell";
import { ApiError } from "@/components/hd/operator-shell";
import { getOperatorAuth } from "@/lib/firebase-client";
import type { DriverProfile } from "@/lib/haul";
import type { PublicConfig } from "@/lib/transport-request";
import { cn } from "@/lib/utils";

export type DriverTab = "home" | "transports" | "offers" | "schedule" | "profile";

export type DriverSession =
  | { status: "loading" }
  | { status: "signed-out"; auth: Auth }
  | { status: "checking"; auth: Auth; user: User }
  | { status: "driver"; auth: Auth; user: User; driver: DriverProfile }
  | { status: "not-driver"; auth: Auth; user: User; message: string }
  | { status: "error"; auth: Auth; user: User; message: string };

export function useDriverSession(firebase: PublicConfig["firebase"]) {
  const [session, setSession] = useState<DriverSession>({ status: "loading" });

  const check = useCallback(async (auth: Auth, user: User) => {
    setSession({ status: "checking", auth, user });
    try {
      const me = await operatorFetch<{ driver: DriverProfile }>(user, "/api/driver/me");
      if (auth.currentUser?.uid !== user.uid) return;
      setSession({ status: "driver", auth, user, driver: me.driver });
    } catch (error) {
      if (auth.currentUser?.uid !== user.uid) return;
      if (error instanceof ApiError && error.status === 403) {
        setSession({ status: "not-driver", auth, user, message: error.message });
      } else if (error instanceof ApiError && error.status === 401) {
        const { signOut } = await import("firebase/auth");
        await signOut(auth);
        setSession({ status: "signed-out", auth });
      } else {
        setSession({
          status: "error",
          auth,
          user,
          message: error instanceof Error ? error.message : "Couldn't reach HaulDirect.",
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
        if (!user) setSession({ status: "signed-out", auth });
        else void check(auth, user);
      });
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [firebase, check]);

  return { session, retry: () => {
    if (session.status === "error" || session.status === "not-driver") void check(session.auth, session.user);
  } };
}

export function DriverFrame({
  active,
  children,
  wide,
}: {
  active: DriverTab;
  children: ReactNode;
  wide?: ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-[#0A0C10] text-[#F4F1EA]">
      <div className="mx-auto grid w-full max-w-[1180px] lg:grid-cols-[430px_minmax(0,1fr)] lg:gap-8 lg:px-8 lg:py-8">
        <div className="mx-auto w-full max-w-[430px] px-4 pb-28 pt-[max(0.75rem,env(safe-area-inset-top))] lg:px-0">
          {children}
        </div>
        <aside className="hidden lg:block">{wide}</aside>
      </div>
      <DriverTabs active={active} />
    </div>
  );
}

export function DriverTabs({ active }: { active: DriverTab }) {
  const items: Array<{ id: DriverTab; label: string; to: "/driver" | "/driver/transports" | "/driver/offers" | "/driver/schedule" | "/driver/profile"; icon: typeof House }> = [
    { id: "home", label: "Home", to: "/driver", icon: House },
    { id: "transports", label: "Transports", to: "/driver/transports", icon: Truck },
    { id: "offers", label: "Offers", to: "/driver/offers", icon: ClipboardList },
    { id: "schedule", label: "Schedule", to: "/driver/schedule", icon: CalendarDays },
    { id: "profile", label: "Profile", to: "/driver/profile", icon: UserRound },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-hd-gold/20 bg-[#0A0C10]/95 px-2 pb-[max(0.4rem,env(safe-area-inset-bottom))] pt-1 backdrop-blur-xl">
      <div className="mx-auto grid max-w-[430px] grid-cols-5">
        {items.map((item) => {
          const on = item.id === active;
          const Icon = item.icon;
          if (item.id === "offers") {
            return (
              <Link key={item.id} to={item.to} className="flex flex-col items-center gap-1 text-[10px] font-semibold text-hd-gold-hi">
                <span className="bg-gold -mt-5 grid size-12 place-items-center rounded-full text-[#0A0C10] shadow-[0_10px_24px_-8px_color-mix(in_srgb,var(--hd-gold)_80%,transparent)]">
                  <Icon className="size-5" />
                </span>
                Offers
              </Link>
            );
          }
          return (
            <Link key={item.id} to={item.to} className={cn("flex flex-col items-center gap-1 py-1 text-[10px] font-semibold", on ? "text-hd-gold-hi" : "text-[#C7CCD3]/70")}>
              <Icon className="size-5" />
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function DriverGate({
  firebase,
  children,
}: {
  firebase: PublicConfig["firebase"];
  children: (session: Extract<DriverSession, { status: "driver" }>) => ReactNode;
}) {
  const { session } = useDriverSession(firebase);
  const navigate = useNavigate();
  const leave = session.status === "signed-out" || session.status === "not-driver" || session.status === "error";
  useEffect(() => {
    if (leave) void navigate({ to: "/driver/sign-in", replace: true });
  }, [leave, navigate]);
  if (session.status !== "driver") {
    return (
      <div className="grid min-h-dvh place-items-center bg-[#0A0C10]">
        <Loader2 className="size-7 animate-spin text-hd-gold" />
      </div>
    );
  }
  return <AppearanceProvider key={session.user.uid} user={session.user}>{children(session)}</AppearanceProvider>;
}

export function DriverMark() {
  return (
    <Link to="/driver" aria-label="Driver home">
      <Wordmark size="sm" />
    </Link>
  );
}
