import type { TierColourRole } from "./challengeAlgorithm";
export type ColourSurface = "phone" | "desktop";
const TIER_TOKENS: Record<ColourSurface, Record<TierColourRole, string>> = {
  phone: { warning: "--m-warning", neutral: "--m-ink-2", accent: "--m-gold", teal: "--m-teal", violet: "--m-violet", danger: "--m-red" },
  desktop: { warning: "--d-warning", neutral: "--d-ink-2", accent: "--d-accent", teal: "--d-cat-electronic", violet: "--d-cat-jazz", danger: "--d-danger" },
};
export function tierColour(role: TierColourRole, surface: ColourSurface): string {
  return `var(${TIER_TOKENS[surface][role]})`;
}
export function outcomeColour(outcome: "right" | "wrong", surface: ColourSurface): string {
  const token = outcome === "right" ? (surface === "phone" ? "--m-green" : "--d-success") : surface === "phone" ? "--m-red" : "--d-danger";
  return `var(${token})`;
}
export const COLOUR_TOKENS: Record<ColourSurface, string[]> = { phone: Object.values(TIER_TOKENS.phone), desktop: Object.values(TIER_TOKENS.desktop) };
