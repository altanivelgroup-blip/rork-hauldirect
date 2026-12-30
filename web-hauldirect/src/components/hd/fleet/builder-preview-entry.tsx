import { useState } from "react";
import { GoldButton } from "@/components/hd/brand";
import { FleetDashboard } from "@/components/hd/fleet/dashboard";
import { PreviewAppearanceProvider } from "@/components/hd/appearance";
import { NotConnected, OperatorBackdrop } from "@/components/hd/operator-shell";
import type { Lang } from "@/lib/fleet-i18n";
import type { PublicConfig } from "@/lib/transport-request";

// This is a UI review session, not a Firebase user or authentication bypass.
// The live server remains unavailable without its normal authenticated token.
export function BuilderPreviewEntry({ config }: { config: PublicConfig }) {
  const [entered, setEntered] = useState(false);
  const [lang, setLang] = useState<Lang>("en");
  if (!config.builderPreview || config.firebase || config.mode !== "demo") return <OperatorBackdrop><NotConnected config={config}/></OperatorBackdrop>;
  if (entered) return <OperatorBackdrop><PreviewAppearanceProvider><FleetDashboard preview lang={lang} onLang={setLang} onSignOut={()=>setEntered(false)}/></PreviewAppearanceProvider></OperatorBackdrop>;
  return <OperatorBackdrop><NotConnected config={config} previewAction={
    <div className="mt-6 space-y-3">
      <GoldButton type="button" onClick={()=>setEntered(true)}>Quick Sign In — Builder Preview</GoldButton>
      <p className="text-sm text-[#C7CCD3]">No email or password. Explore the operator dashboard, test driver profiles, assignments, messages and test evidence in this session only. No real account, database, payments or messaging is connected. Use fictional evidence only.</p>
    </div>
  }/></OperatorBackdrop>;
}

