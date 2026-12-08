const FIRST_PLAY_KEY = "groove_first_play_done";
export function hasStartedPlayback(): boolean {
  try {
    return localStorage.getItem(FIRST_PLAY_KEY) === "true";
  } catch {
    return false;
  }
}
export function markPlaybackStarted(): void {
  try {
    localStorage.setItem(FIRST_PLAY_KEY, "true");
  } catch {
    /* the prompt will simply appear again; nothing else depends on this */
  }
}
export function resetFirstRunRecord(): void {
  try {
    localStorage.removeItem(FIRST_PLAY_KEY);
  } catch {
    /* nothing to do */
  }
}
