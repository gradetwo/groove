const STORAGE_KEY = "groove_debug_v1";
type Listener = () => void;
const listeners = new Set<Listener>();
function read(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}
let enabled = typeof localStorage === "undefined" ? false : read();
export function isDebugModeEnabled(): boolean {
  return enabled;
}
export function setDebugModeEnabled(next: boolean): void {
  if (enabled === next) return;
  enabled = next;
  try {
    localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
  } catch {
    /* private mode: the switch still works for this session */
  }
  for (const listener of listeners) listener();
}
export function subscribeDebugMode(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function debugModeForcedByUrl(search: string = typeof window === "undefined" ? "" : window.location.search): boolean {
  try {
    return new URLSearchParams(search).get("diag") === "1";
  } catch {
    return false;
  }
}
function resetDebugModeForTests(): void {
  enabled = false;
  listeners.clear();
}
