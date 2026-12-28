// Fixed, readable palettes keep carrier branding safe and backward compatible.
export const CARD_THEMES = {
  gold: { en: "Champagne gold", es: "Oro champán", light: "#E8C979", base: "#C9A24B", dark: "#A9802E" },
  blue: { en: "Sapphire blue", es: "Azul zafiro", light: "#93C5FD", base: "#60A5FA", dark: "#3B82F6" },
  emerald: { en: "Emerald", es: "Esmeralda", light: "#6EE7B7", base: "#34D399", dark: "#10B981" },
  silver: { en: "Platinum silver", es: "Plata platino", light: "#E2E8F0", base: "#B8C4D4", dark: "#94A3B8" },
  red: { en: "Ruby red", es: "Rojo rubí", light: "#FDA4AF", base: "#FB7185", dark: "#F43F5E" },
  purple: { en: "Amethyst", es: "Amatista", light: "#D8B4FE", base: "#C084FC", dark: "#A855F7" },
} as const;

export type CardAccent = keyof typeof CARD_THEMES;
export function normalizeCardAccent(value: unknown): CardAccent {
  return typeof value === "string" && Object.hasOwn(CARD_THEMES, value) ? (value as CardAccent) : "gold";
}
export function cardTheme(value: unknown) {
  return CARD_THEMES[normalizeCardAccent(value)];
}
export function cardGradient(value: unknown) {
  const { light, base, dark } = cardTheme(value);
  return `linear-gradient(135deg, ${light}, ${base} 60%, ${dark})`;
}
