import { DEFAULT_SKIN, SKINS } from "../../data/skins";
import type { SkinId } from "../../types/skin";
export const SKIN_STORAGE_KEY = "groove_skin_v1";
export const SKIN_CHANGED_EVENT = "groove_skin_changed";
export function normaliseSkin(value: string | null | undefined): SkinId {
  return SKINS.some((skin) => skin.id === value) ? (value as SkinId) : DEFAULT_SKIN;
}
export function loadSkin(): SkinId {
  try {
    return normaliseSkin(window.localStorage.getItem(SKIN_STORAGE_KEY));
  } catch {
    return DEFAULT_SKIN;
  }
}
export function saveSkin(id: SkinId): void {
  const skin = normaliseSkin(id);
  try {
    window.localStorage.setItem(SKIN_STORAGE_KEY, skin);
  } catch {
    /* private mode: the choice simply does not survive the session */
  }
  try {
    window.dispatchEvent(new CustomEvent(SKIN_CHANGED_EVENT, { detail: { skin } }));
  } catch {
    /* no window (a test environment without a DOM): the attribute is still applied by the caller */
  }
}
