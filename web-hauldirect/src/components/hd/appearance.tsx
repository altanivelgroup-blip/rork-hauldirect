import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Check, Palette, RefreshCw, Settings } from "lucide-react";
import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { GoldButton } from "@/components/hd/brand";
import { operatorFetch } from "@/components/hd/operator-shell";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CARD_THEMES, cardGradient, cardTheme, normalizeCardAccent } from "@/lib/card-theme";
import type { CardAccent } from "@/lib/card-theme";
import type { Lang } from "@/lib/fleet-i18n";

type Appearance = { accent: CardAccent; role: "owner" | "driver" };
type AppearanceQuery = {data?:Appearance;isPending:boolean;isError:boolean;error:Error|null;refetch:()=>Promise<unknown>};
type AppearanceContextValue = { query: AppearanceQuery; draft: CardAccent | null; preview: (accent: CardAccent | null) => void; save: (accent: CardAccent) => Promise<void>; local?:boolean };
const Context = createContext<AppearanceContextValue | null>(null);

function useAppearanceQuery(user: User) {
  return useQuery({
    queryKey: ["appearance", user.uid],
    queryFn: () => operatorFetch<Appearance>(user, "/api/fleet/appearance", { cache: "no-store" }),
    staleTime: 15_000,
    refetchInterval: 60_000,
    retry: 1,
  });
}

function useAccentTheme(accent:CardAccent) {
  useEffect(() => {
    const root = document.documentElement;
    const prior = ["--hd-gold", "--hd-gold-hi"].map((v) => root.style.getPropertyValue(v));
    const theme = cardTheme(accent);
    root.style.setProperty("--hd-gold", theme.base);
    root.style.setProperty("--hd-gold-hi", theme.light);
    return () => {
      ["--hd-gold", "--hd-gold-hi"].forEach((v, i) => prior[i] ? root.style.setProperty(v, prior[i]) : root.style.removeProperty(v));
    };
  }, [accent]);
}

export function AppearanceProvider({ user, children }: { user: User; children: ReactNode }) {
  const query = useAppearanceQuery(user);
  const client = useQueryClient();
  const [draft, setDraft] = useState<CardAccent | null>(null);
  const accent = draft ?? normalizeCardAccent(query.data?.accent);
  useAccentTheme(accent);
  async function save(next: CardAccent) {
    const result = await operatorFetch<Appearance>(user, "/api/fleet/appearance", { method: "POST", body: JSON.stringify({ accent: next }) });
    await client.cancelQueries({ queryKey: ["appearance", user.uid] });
    client.setQueryData(["appearance", user.uid], result);
    setDraft(null);
  }
  return <Context.Provider value={{ query, draft, preview: setDraft, save }}>{children}</Context.Provider>;
}

// Disconnected review: in-memory only, never calls Firebase or operatorFetch.
export function PreviewAppearanceProvider({children}:{children:ReactNode}) {
  const [current,setCurrent]=useState<CardAccent>("gold");
  const [draft,setDraft]=useState<CardAccent|null>(null);
  useAccentTheme(draft??current);
  return <Context.Provider value={{
    query:{data:{accent:current,role:"owner"},isPending:false,isError:false,error:null,refetch:async()=>undefined},
    draft,preview:setDraft,save:async accent=>{setCurrent(accent);setDraft(null);},local:true,
  }}>{children}</Context.Provider>;
}

export function AppearanceButton({ lang = "en", className = "" }: { lang?: Lang; className?: string }) {
  const context = useContext(Context);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const es = lang === "es";
  if (!context || context.query.data?.role === "driver") return null;
  const { query, draft, preview, save } = context;
  const current = normalizeCardAccent(query.data?.accent);
  const selection = draft ?? current;
  const title = es ? "Apariencia" : "Appearance";
  function close(next: boolean) {
    if (busy && !next) return;
    setOpen(next);
    setError("");
    setSaved(false);
    if (!next) preview(null);
  }
  async function submit() {
    setBusy(true);
    setError("");
    try {
      await save(selection);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : (es ? "No se pudo guardar." : "Couldn't save your appearance."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" onClick={() => close(true)} className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-hd-gold/45 px-3 text-[13px] font-semibold text-hd-gold-hi active:scale-95 ${className}`}>
        <Settings className="size-4" /> {es ? "Configuración" : "Settings"}
      </button>
      <Sheet open={open} onOpenChange={close}>
        <SheetContent side="right" className="w-full overflow-y-auto border-l border-hd-gold/40 bg-[#0F1A2B] p-5 text-[#F4F1EA] sm:max-w-lg">
          <SheetHeader>
            <SheetTitle className="text-left text-[24px] font-bold"><Palette className="mr-2 inline size-5 text-hd-gold-hi"/>{title}</SheetTitle>
            <SheetDescription className="text-left text-[14px] text-[#C7CCD3]">{context.local ? (es?"Prueba los colores sin cambiar datos reales. Se restablecen al salir de la vista de prueba.":"Try the workspace colors. Preview settings reset when you leave; nothing is saved to Firebase.") : (es ? "Personaliza los colores de tu espacio de trabajo. La elección se guarda para tu empresa." : "Make HaulDirect your own. Your company’s dashboard, dispatch and driver web screens share this color.")}</SheetDescription>
          </SheetHeader>
          {query.isPending ? <p className="mt-6 text-sm" role="status">{es ? "Cargando apariencia…" : "Loading appearance…"}</p> : query.isError ? (
            <div className="mt-6 space-y-3"><p role="alert" className="text-sm text-[#FCA5A5]">{query.error?.message ?? (es?"No se pudo cargar.":"Could not load appearance.")}</p><GoldButton onClick={() => void query.refetch()}><RefreshCw className="size-4" /> {es ? "Reintentar" : "Retry"}</GoldButton></div>
          ) : (
            <div className="mt-6 flex flex-col gap-5">
              <fieldset disabled={busy} className="space-y-3">
                <legend className="mb-3 text-[14px] font-semibold">{es ? "Color de la interfaz" : "Dashboard accent color"}</legend>
                <div className="grid grid-cols-2 gap-3">
                  {Object.entries(CARD_THEMES).map(([key, theme]) => (
                    <label key={key} className="flex min-h-[66px] cursor-pointer items-center gap-2 rounded-2xl border bg-[#141A24] p-3 text-[13px] font-semibold" style={{ borderColor: selection === key ? theme.base : "#ffffff20" }}>
                      <input type="radio" name="dashboardAccent" value={key} checked={selection === key} onChange={() => { preview(normalizeCardAccent(key)); setSaved(false); setError(""); }} className="sr-only" />
                      <span className="grid size-8 shrink-0 place-items-center rounded-full text-[#0A0C10]" style={{ background: cardGradient(key) }}>{selection === key && <Check className="size-4" />}</span>
                      {theme[lang]}
                    </label>
                  ))}
                </div>
              </fieldset>
              <section className="rounded-2xl border border-hd-gold/30 bg-[#141A24] p-4">
                <p className="text-xs font-bold tracking-widest text-hd-gold-hi">{es ? "VISTA PREVIA" : "LIVE PREVIEW"}</p>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="font-semibold">{es ? "Panel de control" : "Dispatch dashboard"}</span>
                  <span className="bg-gold rounded-full px-4 py-2 text-sm font-semibold text-[#0A0C10]">{es ? "Activo" : "Active tab"}</span>
                </div>
                <p className="mt-3 text-sm text-hd-gold-hi">{es ? "Color de botones, iconos y bordes" : "Buttons, icons, borders and highlights"}</p>
              </section>
              <p className="text-[13px] text-[#C7CCD3]/80">{es ? "El estado de seguridad, éxito y error conserva sus colores. La tarjeta QR tiene su propio color." : "Safety and status colors stay unchanged. Your QR business card keeps its own color setting."}</p>
              {error && <p role="alert" className="text-sm text-[#FCA5A5]">{error}</p>}
              {saved && <p role="status" className="flex items-center gap-2 text-sm font-semibold text-[#34C759]"><Check className="size-4" /> {es ? "Apariencia guardada" : "Appearance saved"}</p>}
              <GoldButton onClick={() => void submit()} loading={busy} disabled={selection === current}>{es ? "Guardar apariencia" : "Save appearance"}</GoldButton>
              <button type="button" disabled={busy || selection === "gold"} onClick={() => { preview("gold"); setSaved(false); setError(""); }} className="min-h-11 rounded-full border border-hd-gold/40 text-[14px] font-semibold text-hd-gold-hi disabled:opacity-50">{es ? "Restaurar oro" : "Restore champagne gold"}</button>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

