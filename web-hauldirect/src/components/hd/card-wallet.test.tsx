import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { LockedCard, UnlockedCard } from "./card-wallet";
import type { WalletCard } from "@/lib/billing";

const card: WalletCard = { companyName: "Fixture Carrier", driverName: "Fixture Driver", phone: "5550000000", email: "fixture@example.invalid", usdot: "123", mc: "456", insurance: "Self-reported", equipment: "Open trailer", slug: "fixture", url: "https://example.invalid/c/fixture", logoUrl: "", fleetSize: 1, cardAccent: "blue" };

it("locked card contains no carrier details or QR image and no share action", () => {
  const html = renderToStaticMarkup(<LockedCard />);
  expect(html).toContain("Locked business card");
  expect(html).not.toContain("Fixture Carrier");
  expect(html).not.toContain("Carrier business card QR code");
  expect(html).not.toContain("Share card</button>");
});
it("authorized card renders the selected palette, actual carrier identity, QR and share actions", () => {
  const html = renderToStaticMarkup(<UnlockedCard wallet={{ role: "driver", name: "Driver", card }} />);
  for (const value of ["Fixture Carrier", "USDOT", "MC", "123", "456", "Self-reported", "Carrier business card QR code", "#60A5FA", "Share card", "Save QR", card.url]) expect(html).toContain(value);
});
