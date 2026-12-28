import { expect, it } from "vitest";
import { siteOriginOf } from "./site-origin";
it("uses actual deployment origin rather than untrusted former Rork header", () => {
  expect(siteOriginOf(new Request("https://rork-hauldirect.vercel.app/foo", { headers: { "x-rork-site-origin": "https://other.example" } }))).toBe("https://rork-hauldirect.vercel.app");
});
