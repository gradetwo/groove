import { useCallback, useEffect, useState } from "react";
import { SKINS } from "../data/skins";
import type { SkinId } from "../types/skin";
import { loadSkin, saveSkin, SKIN_CHANGED_EVENT } from "../features/settings/skinPrefs";
const CHARACTER_SHEETS: Partial<Record<SkinId, () => Promise<unknown>>> = {
  minimal: () => import("../styles/skin-minimal.css"),
  comic: () => import("../styles/skin-comic.css"),
  soviet: () => import("../styles/skin-soviet.css"),
  sovietYears: () => import("../styles/skin-sovietYears.css"),
  pixel: () => import("../styles/skin-pixel.css"),
};
let paletteSheet: Promise<void> | undefined;
export function loadSkinPalettes(): Promise<void> {
  paletteSheet ??= import("../styles/desktopSkins.css").then(
    () => undefined,
    () => undefined
  );
  return paletteSheet;
}
export function loadCharacterSheet(id: SkinId): void {
  if (id === "default") return;
  void loadSkinPalettes();
  void CHARACTER_SHEETS[id]?.().catch(() => {
    /* A missing character sheet is a cosmetic loss, never a reason to break the app. */
  });
}
export const SKIN_ATTRIBUTE = "data-skin";
export function applySkin(id: SkinId, root?: HTMLElement | null): void {
  const el = root ?? (typeof document !== "undefined" ? document.documentElement : null);
  if (!el) return;
  el.setAttribute(SKIN_ATTRIBUTE, id);
  loadCharacterSheet(id);
}
export function applyStoredSkin(root?: HTMLElement | null): SkinId {
  const skin = loadSkin();
  applySkin(skin, root);
  return skin;
}
export interface SkinControl { skin: SkinId; setSkin: (id: SkinId) => void; }
export function useSkin(): SkinControl & { skins: typeof SKINS } {
  const [skin, setLocalSkin] = useState<SkinId>(() => loadSkin());
  useEffect(() => {
    applySkin(skin);
    const onChanged = () => setLocalSkin(loadSkin());
    window.addEventListener(SKIN_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(SKIN_CHANGED_EVENT, onChanged);
  }, [skin]);
  const setSkin = useCallback((id: SkinId) => {
    saveSkin(id);
  }, []);
  return { skin, setSkin, skins: SKINS };
}
