import { expect, it } from "vitest";
import { CARD_THEMES, cardGradient, normalizeCardAccent } from "./card-theme";

it("falls back to champagne gold for missing, old-client and unexpected values", () => {
  for (const value of [undefined, null, "", "unknown", "constructor", "__proto__", {}, 5, "url(javascript:foo)"]) {
    expect(normalizeCardAccent(value)).toBe("gold");
    expect(cardGradient(value)).toBe(cardGradient("gold"));
  }
});
it("has six independent named palettes, no arbitrary CSS from user data", () => {
  expect(Object.keys(CARD_THEMES)).toEqual(["gold", "blue", "emerald", "silver", "red", "purple"]);
  expect(new Set(Object.keys(CARD_THEMES).map(cardGradient)).size).toBe(6);
  for (const key of Object.keys(CARD_THEMES)) expect(normalizeCardAccent(key)).toBe(key);
});
