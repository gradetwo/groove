import { LIGHT_PLAYER_CLASS, loadLightPlayer } from "../features/settings/lightPlayerPrefs";
export function applyLightPlayer(enabled: boolean, root?: HTMLElement | null): void {
  const el = root ?? (typeof document !== "undefined" ? document.documentElement : null);
  if (!el) return;
  el.classList.toggle(LIGHT_PLAYER_CLASS, Boolean(enabled));
}
export function applyStoredLightPlayer(root?: HTMLElement | null): boolean {
  const enabled = loadLightPlayer();
  applyLightPlayer(enabled, root);
  return enabled;
}
