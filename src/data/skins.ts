import type { SkinId } from "../types/skin";
export interface SkinDefinition { id: SkinId; nameKey: string; blurbKey: string; preview: { ground: string; ink: string; accent: string }; }
export const SKINS: readonly SkinDefinition[] = [
  { id: "default", nameKey: "skin_default_name", blurbKey: "skin_default_blurb", preview: { ground: "#0b0b14", ink: "#f3f3f9", accent: "#5eead4" } },
  { id: "minimal", nameKey: "skin_minimal_name", blurbKey: "skin_minimal_blurb", preview: { ground: "#fafafa", ink: "#141414", accent: "#2358e6" } },
  { id: "comic", nameKey: "skin_comic_name", blurbKey: "skin_comic_blurb", preview: { ground: "#f4e9d2", ink: "#111014", accent: "#ff2d95" } },
  { id: "soviet", nameKey: "skin_soviet_name", blurbKey: "skin_soviet_blurb", preview: { ground: "#1b1e21", ink: "#ede4cc", accent: "#c8452b" } },
  { id: "sovietYears", nameKey: "skin_soviet_years_name", blurbKey: "skin_soviet_years_blurb", preview: { ground: "#f4f1e1", ink: "#111111", accent: "#cc0000" } },
  { id: "pixel", nameKey: "skin_pixel_name", blurbKey: "skin_pixel_blurb", preview: { ground: "#10121c", ink: "#e8e8f0", accent: "#4ce0b3" } },
];
export const DEFAULT_SKIN: SkinId = "default";
