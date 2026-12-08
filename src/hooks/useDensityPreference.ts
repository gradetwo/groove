import { useEffect } from "react";
import { loadLayoutPrefs, type DensityTier } from "../features/sequencer/layoutPrefs";
export const DENSITY_ATTRIBUTE = "data-density";
export function applyDensity(tier: DensityTier, root?: HTMLElement | null): void {
  const el = root ?? (typeof document !== "undefined" ? document.documentElement : null);
  if (!el) return;
  el.setAttribute(DENSITY_ATTRIBUTE, tier);
}
export function useDensityPreference(): void {
  useEffect(() => {
    applyDensity(loadLayoutPrefs().density);
    const onChange = () => applyDensity(loadLayoutPrefs().density);
    if (typeof window === "undefined") return;
    window.addEventListener("groove_layout_prefs_changed", onChange);
    return () => window.removeEventListener("groove_layout_prefs_changed", onChange);
  }, []);
}
