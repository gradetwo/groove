export const FAB_STORAGE_KEY = "showVirtualKeyboardFab";
export const FAB_PREF_CHANGED_EVENT = "groove_fab_pref_changed";
export function loadKeyboardFabPref(): boolean {
  try {
    const val = localStorage.getItem(FAB_STORAGE_KEY);
    if (val === null) return true;
    return val !== "false";
  } catch {
    return true;
  }
}
export function saveKeyboardFabPref(show: boolean): void {
  try {
    localStorage.setItem(FAB_STORAGE_KEY, String(show));
    window.dispatchEvent(new CustomEvent(FAB_PREF_CHANGED_EVENT, { detail: show }));
  } catch {
    /* ignore quota/security errors in private browsing */
  }
}
