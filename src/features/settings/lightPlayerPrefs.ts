export const LIGHT_PLAYER_STORAGE_KEY = "groove_light_player_v1";
export function normaliseLightPlayer(value: string | null | undefined): boolean {
  return value === "1" || value === "true";
}
export function loadLightPlayer(): boolean {
  try {
    return normaliseLightPlayer(window.localStorage.getItem(LIGHT_PLAYER_STORAGE_KEY));
  } catch {
    return false;
  }
}
export const LIGHT_PLAYER_CLASS = "m-lite";
